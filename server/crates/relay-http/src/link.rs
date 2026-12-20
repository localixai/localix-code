//! A device's link (docs/RELAY.md, "The link"): its `hello` within the deadline, or `1007`; its
//! place in presence, or `4429` at the account's limit; the trust log's tip; then full-duplex
//! framing (`link_io.rs`) until it ends. A newer link ends it `4409`; removal from the log `4410`;
//! token `exp` `4401`; restart `restarting` then `1012`. Only the currently active link updates
//! `seen` and wakes computer watchers on exit.

use crate::held::HeldWs;
use crate::link_io;
use crate::relay::{LinkCmd, Relay, Who};
use crate::socket::{Step, Ws, close, instant, send};
use crate::{trail, trust};
use futures_util::StreamExt as _;
use relay_domain::{Arrival, Close, ConnId, Due, Hello, Liveness, Refused};
use relay_wire::{log_frame, read_hello, restarting_frame};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::mpsc;
use tokio::time::timeout_at;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::error::{CapacityError, Error};

/// How many frames presence may queue for one link.
const QUEUE: usize = 64;

/// Serves a proven link.
pub(crate) async fn serve(relay: Arc<Relay>, mut held: HeldWs, who: Who) {
    let (account, device) = (&who.proven.account, &who.proven.device);
    let Ok(hello) = hello(&relay, &mut held.ws).await else {
        relay.metrics.refused("bad_hello");
        trail::link_ended(device, Close::BadHello);
        return held.close(Close::BadHello).await;
    };
    let (tx, mut rx) = mpsc::channel(QUEUE);
    let fate = relay.fates.watch(account, device, Some(who.admitted.exp));
    let mut fate = fate.heeding(hello.admission().heeds_log());
    let conn = relay.presence.conn();
    if let Err(why) = place(&relay, &who, (conn, hello.clone()), tx) {
        trail::link_ended(device, why);
        return held.close(why).await;
    }
    relay.fates.linked(account, device, conn, who.admitted.exp);
    let (mut ws, guard) = held.into_parts();
    let (why, ws) = match opened(&relay, &mut ws, &who, &hello).await {
        Ok(()) => link_io::run(&relay, ws, &mut rx, (&who, conn), &mut fate).await,
        Err(why) => (why, Some(ws)),
    };
    ended(&relay, ws, (&who, conn), why).await;
    drop(guard);
}

/// What a link does once placed: its row listed, then the log's tip and what waits for it.
async fn opened(relay: &Relay, ws: &mut Ws, who: &Who, hello: &Hello) -> Result<(), Close> {
    listed(relay, who, hello).await?;
    greet(relay, ws, who).await
}

/// The link `conn` of `who` ended with `why`: out of presence; only when this connection was still
/// the active link is `seen` updated and `watches` woken.
async fn ended(relay: &Relay, ws: Option<Ws>, (who, conn): (&Who, ConnId), why: Close) {
    let (account, device) = (&who.proven.account, &who.proven.device);
    let was_current = relay.presence.unlink(device, conn).is_some();
    relay.fates.unlinked(account, device, conn);
    if was_current {
        if relay.computers.left(account, device).await.is_err() {
            trail::computer_unwritten(device, "seen");
        }
        relay.watches.changed(account);
    }
    trail::link_ended(device, why);
    if let Some(mut ws) = ws {
        if why == Close::Restarting {
            let delay = relay.presence.restart_delay(relay.settings.restart_spread);
            let write = Duration::from_millis(relay.settings.liveness.silence.millis())
                .min(Duration::from_secs(5));
            let _sent = send(&mut ws, Message::text(restarting_frame(delay)), write).await;
        }
        close(ws, why).await;
    }
}

/// The link's row in its account's computers, upserted from its hello with remote access on.
async fn listed(relay: &Relay, who: &Who, hello: &Hello) -> Result<(), Close> {
    let (account, device) = (&who.proven.account, &who.proven.device);
    let held: Vec<_> = relay
        .presence
        .links_of(account)
        .into_iter()
        .map(|(d, _)| d)
        .collect();
    let grant = who.admitted.grant.clone();
    let _serial = relay.account_locks.hold(account).await;
    let written = relay.computers.linked(account, device, hello, grant, &held);
    let listed = written.await.map_err(|_down| {
        trail::computer_unwritten(device, "linked");
        Close::Unavailable
    });
    relay.watches.changed(account);
    listed
}

/// The link's place in presence: the device's older link is told it was replaced.
fn place(
    relay: &Relay,
    who: &Who,
    (conn, hello): (ConnId, Hello),
    link: mpsc::Sender<LinkCmd>,
) -> Result<(), Close> {
    let arrival = Arrival {
        account: who.proven.account.clone(),
        device: who.proven.device.clone(),
        conn,
        hello,
        since: relay.clock.now().secs(),
        grant: who.admitted.grant.clone(),
        link,
    };
    match relay.presence.link(arrival) {
        Ok(Some(left)) => {
            relay.metrics.replaced();
            let _told = left.link.try_send(LinkCmd::Replaced);
            Ok(())
        }
        Ok(None) => Ok(()),
        Err(refused @ (Refused::Limited | Refused::Offline)) => {
            relay.metrics.refused("limited");
            Err(if refused == Refused::Limited {
                Close::Limited
            } else {
                Close::Offline
            })
        }
    }
}

/// The log's tip, then, to a trusted device, the requests waiting for it and N's `rev`.
async fn greet(relay: &Relay, ws: &mut Ws, who: &Who) -> Result<(), Close> {
    let state = trust::state(relay, &who.proven.account).await?;
    let write = Duration::from_millis(relay.settings.liveness.silence.millis());
    let tip = Message::text(log_frame(state.seq(), state.head()));
    if !send(ws, tip, write).await {
        return Err(Close::Normal);
    }
    if state.trusts(&who.proven.device) {
        crate::enroll_tell::replay(relay, &who.proven.account, &who.proven.device).await;
    }
    Ok(())
}

/// The hello, the first text frame within the deadline.
async fn hello(relay: &Relay, ws: &mut Ws) -> Result<Hello, Close> {
    let deadline = instant(
        relay.ticks.as_ref(),
        relay.ticks.now().after(relay.settings.hello),
    );
    loop {
        match timeout_at(deadline, ws.next()).await {
            Ok(Some(Ok(Message::Text(text)))) => return read_hello(&text).ok_or(Close::BadHello),
            Ok(Some(Ok(Message::Ping(_) | Message::Pong(_) | Message::Frame(_)))) => {}
            Ok(Some(Ok(Message::Binary(_) | Message::Close(_)) | Err(_)) | None) | Err(_) => {
                return Err(Close::BadHello);
            }
        }
    }
}

/// What a frame read from a link, a spare or a stream's control frames mean: a ping's pong to
/// flush, nothing, or the socket's end. Every frame counts as heard.
pub(crate) fn heard(
    live: &mut Liveness,
    relay: &Relay,
    read: Option<Result<Message, Error>>,
) -> Step {
    match read {
        Some(Ok(message)) => {
            live.heard(relay.ticks.now());
            match message {
                Message::Ping(_) => Step::Flush,
                Message::Close(_) => Step::End(Close::Normal),
                Message::Text(_) | Message::Binary(_) | Message::Pong(_) | Message::Frame(_) => {
                    Step::Nothing
                }
            }
        }
        Some(Err(Error::Capacity(CapacityError::MessageTooLong { .. }))) => {
            Step::End(Close::TooLarge)
        }
        Some(Err(_)) | None => Step::End(Close::Normal),
    }
}

/// A ping when one is due, the end after the silence.
pub(crate) fn due(relay: &Relay, live: &mut Liveness) -> Step {
    match live.due(relay.ticks.now()) {
        Some(Due::Ping) => Step::Send(Message::Ping(Vec::new().into())),
        Some(Due::Silent) => Step::End(Close::Silent),
        None => Step::Nothing,
    }
}
