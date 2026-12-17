//! A paired stream (docs/RELAY.md, "Streams"): binary frames pass both ways unchanged and in
//! order; a text frame closes its sender `1003` and the other end `1000`; a frame past the limit
//! closes its sender `1008`; an end that closes with `1000` or a code of `4000` to `4999` closes the
//! other with the same code and reason, and one that closes otherwise or goes closes the other
//! `1000`; either end silent
//! past the limit closes both `1001`; a restart's last phase closes both `1012`. Each frame counts
//! against its sender's byte budget: over it, the frame passes and the sender is not read again
//! until the debt is paid, and its link (if it has one) is told once. An end whose device the
//! trust log removes closes `4410` (not on a stream to a machine that admits by the account), one
//! past its deadline `4401`, the other end `1000`. The
//! pairing is released when the stream ends, however it ended. A machine whose hello named an
//! admission hears first, before any byte, whether the client is a member or a guest.

use crate::fate::Watch;
use crate::link::{due, heard};
use crate::relay::{LinkCmd, Phase, Relay};
use crate::socket::{Step, Ws, act, close, close_as, send, until};
use crate::trail;
use futures_util::StreamExt as _;
use relay_domain::Sub;
use relay_domain::{Admission, ClientWord, Close, DeviceId, Liveness, Moment, Pace, Passed};
use relay_wire::client_frame;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::watch;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::error::Error;

/// One end of a stream: its socket, its device, and the `exp` of the token it was admitted by.
pub(crate) struct End {
    pub(crate) socket: Ws,
    pub(crate) device: DeviceId,
    pub(crate) exp: u64,
}

/// One end while the stream runs.
struct Side {
    end: End,
    fate: Watch,
    live: Liveness,
    /// While over budget, the end is not read until this moment.
    paused: Option<Moment>,
}

/// How an end is closed: for the relay's reason, or with the close the other end sent.
#[derive(Clone, Copy)]
enum Bye {
    Relay(Close),
    Passed(Passed),
}

impl Bye {
    /// Closes `ws` so.
    async fn close(self, ws: Ws) {
        match self {
            Self::Relay(why) => close(ws, why).await,
            Self::Passed(passed) => close_as(ws, passed.code(), passed.reason()).await,
        }
    }

    /// The relay's reason, for its trail: a close passed on is the other end's going.
    const fn why(self) -> Close {
        match self {
            Self::Relay(why) => why,
            Self::Passed(_) => Close::Normal,
        }
    }
}

/// How a stream ended, for each end: (client, machine).
type Ends = (Bye, Bye);

/// Both ends closed for the relay's reasons.
const fn ends(a: Close, b: Close) -> Ends {
    (Bye::Relay(a), Bye::Relay(b))
}

/// Carries frames between `client` and `machine` of `account` until the stream ends; a machine
/// whose hello named an admission is first told whether the client is a member or a guest.
pub(crate) async fn pump(
    relay: Arc<Relay>,
    (account, word): (&Sub, ClientWord),
    client: End,
    mut machine: End,
) {
    let told = mark(&relay, &mut machine, word).await;
    relay.metrics.stream(true);
    let now = relay.ticks.now();
    // A stream to a machine that admits by the account was not let in by the log: a removal
    // from the log ends neither end (docs/RELAY.md, "Admission by the account").
    let heeds = relay
        .presence
        .admission_of(account, &machine.device)
        .is_none_or(Admission::heeds_log);
    let side = |end: End| Side {
        fate: relay
            .fates
            .watch(account, &end.device, end.exp)
            .heeding(heeds),
        end,
        live: Liveness::new(relay.settings.liveness, now),
        paused: None,
    };
    let (mut a, mut b) = (side(client), side(machine));
    let (why_a, why_b) = if told {
        run(&relay, &mut a, &mut b).await
    } else {
        ends(Close::Normal, Close::Normal)
    };
    relay.presence.release(&b.end.device, &a.end.device);
    relay.metrics.stream(false);
    trail::stream_ended(&a.end.device, &b.end.device, why_a.why());
    tokio::join!(why_a.close(a.end.socket), why_b.close(b.end.socket));
}

/// The relay's word on the client, `{"client":"member"}` or `{"client":"guest"}`, sent on the
/// machine's end before anything else, when its hello named an admission (docs/RELAY.md,
/// "Streams"). The word was decided when the stream was paired, under presence's lock, so it
/// never hangs on a link that went since. Nothing is read from the client before the pump runs,
/// so no byte of it can pass this word; whether the machine's end took it (a word that could not
/// be written closes both ends, never leaves the stream unmarked).
async fn mark(relay: &Relay, machine: &mut End, word: ClientWord) -> bool {
    let member = match word {
        ClientWord::Unsaid => return true,
        ClientWord::Member => true,
        ClientWord::Guest => false,
    };
    let frame = Message::text(client_frame(member));
    let write = Duration::from_millis(relay.settings.liveness.silence.millis());
    send(&mut machine.socket, frame, write).await
}

/// What woke the pump.
enum Event {
    Phase,
    A(Option<Result<Message, Error>>),
    B(Option<Result<Message, Error>>),
    Due,
    FateA(Close),
    FateB(Close),
}

async fn run(relay: &Relay, a: &mut Side, b: &mut Side) -> Ends {
    let mut phase = relay.phase.subscribe();
    loop {
        if *phase.borrow_and_update() == Phase::Closing {
            return ends(Close::Restarting, Close::Restarting);
        }
        let ended = match next(relay, &mut phase, a, b).await {
            Event::Phase => None,
            Event::A(read) => carry(relay, a, b, read).await,
            Event::B(read) => carry(relay, b, a, read).await.map(|(from, to)| (to, from)),
            Event::Due => tick(relay, a, b).await,
            Event::FateA(why) => Some(ends(why, Close::Normal)),
            Event::FateB(why) => Some(ends(Close::Normal, why)),
        };
        if let Some(ends) = ended {
            return ends;
        }
    }
}

/// Waits for the next thing on either end; an end over its budget is not read.
async fn next(
    relay: &Relay,
    phase: &mut watch::Receiver<Phase>,
    a: &mut Side,
    b: &mut Side,
) -> Event {
    let due = next_due(a).min(next_due(b));
    let (read_a, read_b) = (a.paused.is_none(), b.paused.is_none());
    tokio::select! {
        _ = phase.changed() => Event::Phase,
        read = a.end.socket.next(), if read_a => Event::A(read),
        read = b.end.socket.next(), if read_b => Event::B(read),
        () = until(relay.ticks.as_ref(), due) => Event::Due,
        event = fated(relay, &mut a.fate, &mut b.fate) => event,
    }
}

/// Resolves when either end's device is removed or reaches its deadline.
async fn fated(relay: &Relay, a: &mut Watch, b: &mut Watch) -> Event {
    tokio::select! {
        why = a.ended(relay) => Event::FateA(why),
        why = b.ended(relay) => Event::FateB(why),
    }
}

/// The next moment `side` needs the pump: its liveness, or the end of its pause.
fn next_due(side: &Side) -> Moment {
    side.paused
        .map_or_else(|| side.live.next_due(), |p| p.min(side.live.next_due()))
}

/// A frame read from `from`: carried to `to`, or how the stream ends, as (from, to).
async fn carry(
    relay: &Relay,
    from: &mut Side,
    to: &mut Side,
    read: Option<Result<Message, Error>>,
) -> Option<Ends> {
    let write = Duration::from_millis(relay.settings.liveness.silence.millis());
    let data = match read {
        Some(Ok(Message::Binary(data))) => data,
        Some(Ok(Message::Text(_))) => return Some(ends(Close::BinaryOnly, Close::Normal)),
        Some(Ok(Message::Close(Some(frame))))
            if let Some(passed) = Passed::new(u16::from(frame.code), &frame.reason) =>
        {
            return Some((Bye::Relay(Close::Normal), Bye::Passed(passed)));
        }
        other => {
            let step = heard(&mut from.live, relay, other);
            return act(&mut from.end.socket, step, write)
                .await
                .map(|why| ends(why, Close::Normal));
        }
    };
    from.live.heard(relay.ticks.now());
    let length = data.len();
    let pace = relay.presence.pace(&from.end.device, length);
    if !send(&mut to.end.socket, Message::Binary(data), write).await {
        return Some(ends(Close::Normal, Close::Normal));
    }
    relay.metrics.carried(length);
    if let Pace::Wait { span, notice } = pace {
        from.paused = Some(relay.ticks.now().after(span));
        if notice && let Some(link) = relay.presence.link_of(&from.end.device) {
            let _told = link.try_send(LinkCmd::Throttled(span));
        }
    }
    None
}

/// What is due on either end now.
async fn tick(relay: &Relay, a: &mut Side, b: &mut Side) -> Option<Ends> {
    let now = relay.ticks.now();
    let write = Duration::from_millis(relay.settings.liveness.silence.millis());
    for side in [&mut *a, &mut *b] {
        if side.paused.is_some_and(|p| p.has_passed(now)) {
            side.paused = None;
        }
    }
    let (step_a, step_b) = (due(relay, &mut a.live), due(relay, &mut b.live));
    if matches!(step_a, Step::End(_)) || matches!(step_b, Step::End(_)) {
        return Some(ends(Close::Silent, Close::Silent));
    }
    let gone_a = act(&mut a.end.socket, step_a, write).await;
    let gone_b = act(&mut b.end.socket, step_b, write).await;
    gone_a
        .or(gone_b)
        .map(|_gone| ends(Close::Normal, Close::Normal))
}
