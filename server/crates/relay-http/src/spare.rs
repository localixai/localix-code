//! A machine's spare stream (docs/RELAY.md, "Streams"): dialled ahead with the same admission, held
//! for the next client of that machine. It needs the machine's link (`4404` without one); a newer
//! spare ends it `1000`, as does its link going away; until a client takes it, it is pinged and
//! ends after the silence limit. A data frame before a client ends it `1000`: nothing waits to
//! read it. A machine outside its account's trust log is `4403`, unless its link says it admits
//! by the account; one the log removes while it waits ends `4410` (not one that admits by the
//! account), and one past its deadline `4401` (docs/RELAY.md, "Admission by the log").
//! Taken, it is one client's stream until either end goes.

use crate::fate::Watch;
use crate::held::HeldWs;
use crate::link::{due, heard};
use crate::pump::{End, pump};
use crate::relay::{Joining, Phase, Relay, Who};
use crate::socket::{Step, Ws, act, until};
use crate::trust;
use futures_util::StreamExt as _;
use relay_domain::{Close, ConnId, DeviceId, Liveness, Moment};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{oneshot, watch};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::error::Error;

/// Serves a proven spare.
pub(crate) async fn serve(relay: Arc<Relay>, ws: HeldWs, who: Who) {
    let offered = match trust::holds(&relay, &who.proven.account, &who.proven.device).await {
        Ok(admission) => offer(&relay, &who.proven.device).map(|held| (held, admission)),
        Err(why) => Err(why),
    };
    match offered {
        Ok((held, admission)) => hold(relay, ws, who, held, admission.heeds_log()).await,
        Err(why) => {
            relay.metrics.refused(why.reason());
            crate::trail::socket_refused("spare", &who.proven.device, why);
            ws.close(why).await;
        }
    }
}

/// The spare's place in presence, beside its link (`4404` without one); an older spare goes.
fn offer(relay: &Relay, device: &DeviceId) -> Result<(ConnId, oneshot::Receiver<Joining>), Close> {
    let conn = relay.presence.conn();
    let (tx, rx) = oneshot::channel();
    match relay.presence.offer_spare(device, conn, tx) {
        Ok(older) => {
            drop(older);
            Ok((conn, rx))
        }
        Err(_unlinked) => Err(Close::Offline),
    }
}

/// Holds the offered spare until a client takes it, then pumps their stream.
async fn hold(
    relay: Arc<Relay>,
    mut ws: HeldWs,
    who: Who,
    (conn, mut rx): (ConnId, oneshot::Receiver<Joining>),
    heeds_log: bool,
) {
    let Who { proven, admitted } = who;
    let device = proven.device;
    let fate = relay
        .fates
        .watch(&proven.account, &device, Some(admitted.exp));
    let mut fate = fate.heeding(heeds_log);
    match wait(&relay, &mut ws.ws, (&mut rx, &mut fate)).await {
        Ok(joining) => {
            let machine = End {
                socket: ws,
                device,
                exp: Some(admitted.exp),
            };
            let client = End {
                socket: joining.socket,
                device: joining.client,
                exp: joining.exp,
            };
            pump(relay, (&proven.account, joining.word), client, machine).await;
        }
        Err(why) => {
            drop(relay.presence.drop_spare(&device, conn));
            ws.close(why).await;
        }
    }
}

/// What woke a spare's task.
enum Event {
    Phase,
    Joined(Box<Result<Joining, oneshot::error::RecvError>>),
    Read(Option<Result<Message, Error>>),
    Due,
    Fate(Close),
}

/// Waits for a client; why the spare ended when none came.
async fn wait(
    relay: &Relay,
    ws: &mut Ws,
    (rx, fate): (&mut oneshot::Receiver<Joining>, &mut Watch),
) -> Result<Joining, Close> {
    let mut live = Liveness::new(relay.settings.liveness, relay.ticks.now());
    let mut phase = relay.phase.subscribe();
    let write = Duration::from_millis(relay.settings.liveness.silence.millis());
    loop {
        if *phase.borrow_and_update() != Phase::Serving {
            return Err(Close::Restarting);
        }
        let step = match next(relay, ws, (rx, fate), &mut phase, live.next_due()).await {
            // The registry let the spare go: a newer spare, or its link went, as on a removal or
            // a restart (whose drain closes the link first).
            Event::Joined(joined) => return (*joined).map_err(|_let_go| let_go(relay, fate)),
            Event::Read(Some(Ok(Message::Binary(_) | Message::Text(_)))) => {
                Step::End(Close::Normal)
            }
            Event::Read(read) => heard(&mut live, relay, read),
            Event::Phase => Step::Nothing,
            Event::Due => due(relay, &mut live),
            Event::Fate(why) => Step::End(why),
        };
        if let Some(why) = act(ws, step, write).await {
            return Err(why);
        }
    }
}

/// Why a spare the registry let go closes: `4410` when its device was removed, `1012` when the
/// relay is restarting (its link closed by the drain), else `1000`.
fn let_go(relay: &Relay, fate: &Watch) -> Close {
    if fate.removed() {
        Close::Removed
    } else if *relay.phase.borrow() != Phase::Serving {
        Close::Restarting
    } else {
        Close::Normal
    }
}

/// Waits for the next thing on the spare.
async fn next(
    relay: &Relay,
    ws: &mut Ws,
    (rx, fate): (&mut oneshot::Receiver<Joining>, &mut Watch),
    phase: &mut watch::Receiver<Phase>,
    due: Moment,
) -> Event {
    tokio::select! {
        _ = phase.changed() => Event::Phase,
        joined = &mut *rx => Event::Joined(Box::new(joined)),
        read = ws.next() => Event::Read(read),
        () = until(relay.ticks.as_ref(), due) => Event::Due,
        why = fate.ended(relay) => Event::Fate(why),
    }
}
