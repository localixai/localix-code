//! A paired stream (docs/RELAY.md, "Streams"): binary frames pass both ways unchanged and in
//! order. Each socket is split; each direction (`pump_io.rs`) reads one end and writes straight
//! into the other's socket, with no queue between them, so what is in flight is bounded by the
//! sockets' own buffers and a slow reader holds back only the bytes going to it. Each sender
//! paces against its party's bucket, and both ends keep their `HeldWs` guards alive until the
//! closing handshake finishes.

use crate::held::HeldWs;
use crate::pump_io::{Poke, Side, carry};
use crate::relay::Relay;
use crate::socket::{Ws, close, close_as, send};
use crate::trail;
use futures_util::StreamExt as _;
use relay_domain::{Admission, ClientWord, Close, DeviceId, Liveness, Party, Passed, Sub};
use relay_wire::client_frame;
use std::sync::Arc;
use tokio::sync::watch;
use tokio_tungstenite::tungstenite::Message;

/// One end of a stream: its guarded socket, its device, and its token `exp` (`None` for guests).
pub(crate) struct End {
    pub(crate) socket: HeldWs,
    pub(crate) device: DeviceId,
    pub(crate) exp: Option<u64>,
}

/// How an end is closed: for the relay's reason, or with the close the other end sent.
#[derive(Clone, Copy)]
pub(crate) enum Bye {
    Relay(Close),
    Passed(Passed),
}

impl Bye {
    async fn close(self, ws: Ws) {
        match self {
            Self::Relay(why) => close(ws, why).await,
            Self::Passed(passed) => close_as(ws, passed.code(), passed.reason()).await,
        }
    }

    /// The code the other end closed with, where this end only hears it.
    const fn said(self) -> Option<u16> {
        match self {
            Self::Relay(_) => None,
            Self::Passed(passed) => Some(passed.code()),
        }
    }

    const fn why(self) -> Close {
        match self {
            Self::Relay(why) => why,
            Self::Passed(_) => Close::Normal,
        }
    }
}

/// How a stream ended, for each end: (client, machine).
pub(crate) type Ends = (Bye, Bye);

/// Both ends closed for the relay's reasons.
pub(crate) const fn ends(a: Close, b: Close) -> Ends {
    (Bye::Relay(a), Bye::Relay(b))
}

/// Carries frames between `client` and `machine` of `account` until the stream ends; the machine
/// is first told whether the client is a member or a guest.
pub(crate) async fn pump(
    relay: Arc<Relay>,
    (account, word): (&Sub, ClientWord),
    client: End,
    mut machine: End,
) {
    let told = mark(&relay, &mut machine, word).await;
    relay.metrics.stream(true);
    let (ws_a, mut guard_a) = client.socket.into_parts();
    let (ws_b, mut guard_b) = machine.socket.into_parts();
    let now = relay.ticks.now();
    // A stream to a machine that admits by the account was not let in by the log: a removal
    // from the log ends neither end (docs/RELAY.md, "Admission by the account").
    let heeds = relay
        .presence
        .admission_of(account, &machine.device)
        .is_none_or(Admission::heeds_log);
    let asked = Party::client(account, &client.device, word);
    let served = Party::Member(account.clone(), machine.device.clone());
    let side_a = make_side(
        &relay,
        (account, &asked),
        (client.device, client.exp),
        (guard_a.take_grant(), heeds, now),
        true,
    );
    let side_b = make_side(
        &relay,
        (account, &served),
        (machine.device, machine.exp),
        (guard_b.take_grant(), heeds, now),
        false,
    );
    let (dev_a, dev_b) = (side_a.device.clone(), side_b.device.clone());
    let ((why_a, why_b), ws_a, ws_b) = if told {
        run(&relay, (ws_a, side_a), (ws_b, side_b)).await
    } else {
        (ends(Close::Normal, Close::Normal), Some(ws_a), Some(ws_b))
    };
    relay.presence.release(&served, &asked);
    relay.metrics.stream(false);
    let said = why_b.said().map(|code| ("client", code));
    let said = said.or_else(|| why_a.said().map(|code| ("machine", code)));
    trail::stream_ended(&dev_a, &dev_b, why_a.why(), said);
    close_both((ws_a, why_a), (ws_b, why_b)).await;
    drop((guard_a, guard_b));
}

fn make_side(
    relay: &Relay,
    (account, party): (&Sub, &Party),
    (device, exp): (DeviceId, Option<u64>),
    (grant, heeds, now): (Option<crate::fate::Watch>, bool, relay_domain::Moment),
    is_a: bool,
) -> Side {
    let fate = grant
        .unwrap_or_else(|| relay.fates.watch(account, &device, exp))
        .heeding(heeds);
    Side {
        fate,
        bucket: relay.presence.bucket(party),
        device,
        live: Liveness::new(relay.settings.liveness, now),
        is_a,
    }
}

async fn close_both((ws_a, why_a): (Option<Ws>, Bye), (ws_b, why_b): (Option<Ws>, Bye)) {
    let a = async {
        if let Some(ws) = ws_a {
            why_a.close(ws).await;
        }
    };
    let b = async {
        if let Some(ws) = ws_b {
            why_b.close(ws).await;
        }
    };
    tokio::join!(a, b);
}

/// Sends the relay's `{"client":"member"|"guest"}` word before any client byte is read.
async fn mark(relay: &Relay, machine: &mut End, word: ClientWord) -> bool {
    let frame = Message::text(client_frame(word));
    send(&mut machine.socket.ws, frame, relay.write_limit()).await
}

/// Runs both directions, then reunites each socket's halves for the closing handshake.
async fn run(
    relay: &Relay,
    (ws_a, side_a): (Ws, Side),
    (ws_b, side_b): (Ws, Side),
) -> (Ends, Option<Ws>, Option<Ws>) {
    let within = relay.write_limit();
    let (sink_a, stream_a) = ws_a.split();
    let (sink_b, stream_b) = ws_b.split();
    let (poke_a, poke_b) = (Poke::default(), Poke::default());
    let (stop, stopped) = watch::channel(None);
    let ((stream_a, sink_b), (stream_b, sink_a)) = tokio::join!(
        carry(
            relay,
            (stream_a, sink_b),
            side_a,
            (&poke_a, &poke_b),
            (&stop, stopped.clone()),
            within
        ),
        carry(
            relay,
            (stream_b, sink_a),
            side_b,
            (&poke_b, &poke_a),
            (&stop, stopped.clone()),
            within
        ),
    );
    let why = (*stopped.borrow()).unwrap_or_else(|| ends(Close::Normal, Close::Normal));
    (
        why,
        sink_a.reunite(stream_a).ok(),
        sink_b.reunite(stream_b).ok(),
    )
}
