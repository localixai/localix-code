//! A device's link (docs/RELAY.md, "The link"): its `hello` within the deadline, or `1007`; its
//! place in presence, or `4429` at the account's limit; the trust log's tip; then, until it ends,
//! `open`, `throttled`, `log` and enrollment frames sent as the relay asks, the device's `auth`
//! and enrollment frames read (`enroll.rs`), a ping every interval and `1001` after the silence
//! limit. A newer link of the device ends it `4409`; its removal from the log `4410`; its token's
//! `exp` `4401`; a restart ends it with `restarting`, then `1012`. What it leaves (its spare,
//! clients waiting on it) goes with it. A device the log does not hold keeps its link pending:
//! it is not listed, and may only read and append to the log and ask to be enrolled, unless its
//! hello says it admits by the account. The link's row in its account's computers is upserted
//! when it opens and given its `seen` when it ends (`1013` when it cannot be written).

use crate::enroll::on_text;
use crate::fate::Watch;
use crate::relay::{LinkCmd, Phase, Relay, Who};
use crate::socket::{Step, Ws, act, close, instant, send, until};
use crate::{trail, trust};
use futures_util::StreamExt as _;
use relay_domain::{Arrival, Close, ConnId, Due, Hello, Liveness, Moment, Refused};
use relay_wire::{log_frame, open_frame, read_hello, restarting_frame, throttled_frame};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{mpsc, watch};
use tokio::time::timeout_at;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::error::{CapacityError, Error};

/// How many frames presence may queue for one link.
const QUEUE: usize = 64;

/// Serves a proven link.
pub(crate) async fn serve(relay: Arc<Relay>, mut ws: Ws, who: Who) {
    let (account, device) = (&who.proven.account, &who.proven.device);
    let Ok(hello) = hello(&relay, &mut ws).await else {
        relay.metrics.refused("bad_hello");
        trail::link_ended(device, Close::BadHello);
        return close(ws, Close::BadHello).await;
    };
    let (tx, mut rx) = mpsc::channel(QUEUE);
    let fate = relay.fates.watch(account, device, who.admitted.exp);
    let mut fate = fate.heeding(hello.admission().heeds_log());
    let conn = relay.presence.conn();
    if let Err(why) = place(&relay, &who, (conn, hello.clone()), tx) {
        trail::link_ended(device, why);
        return close(ws, why).await;
    }
    relay.fates.linked(account, device, conn, who.admitted.exp);
    let why = match opened(&relay, &mut ws, &who, &hello).await {
        Ok(()) => run(&relay, &mut ws, &mut rx, (&who, conn), &mut fate).await,
        Err(why) => why,
    };
    ended(&relay, ws, (&who, conn), why).await;
}

/// What a link does once placed: its row listed, then the log's tip and what waits for it.
async fn opened(relay: &Relay, ws: &mut Ws, who: &Who, hello: &Hello) -> Result<(), Close> {
    listed(relay, who, hello).await?;
    greet(relay, ws, who).await
}

/// The link `conn` of `who` ended with `why`: out of presence, its row seen now, closed.
async fn ended(relay: &Relay, ws: Ws, (who, conn): (&Who, ConnId), why: Close) {
    let (account, device) = (&who.proven.account, &who.proven.device);
    drop(relay.presence.unlink(device, conn));
    relay.fates.unlinked(account, device, conn);
    if relay.computers.left(account, device).await.is_err() {
        trail::computer_unwritten(device, "seen");
    }
    relay.watches.changed(account);
    trail::link_ended(device, why);
    close(ws, why).await;
}

/// The link's row in its account's computers, upserted from its hello with remote access on;
/// the rows of the account's other links never give way to it. `1013` while the store cannot
/// be written: the list would not say the machine is there.
async fn listed(relay: &Relay, who: &Who, hello: &Hello) -> Result<(), Close> {
    let (account, device) = (&who.proven.account, &who.proven.device);
    let held: Vec<_> = relay
        .presence
        .links_of(account)
        .into_iter()
        .map(|(d, _)| d)
        .collect();
    let grant = who.admitted.grant.clone();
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
            // The old link's task also ends when its queue's last sender goes.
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

/// The log's tip, then, to a trusted device, the requests waiting for it and N's `rev` of each
/// request it accepted (`enroll_tell::replay`, through its link's queue once it is held).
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

/// What woke a link's task.
enum Event {
    Phase,
    Cmd(Option<LinkCmd>),
    Read(Option<Result<Message, Error>>),
    Due,
    Fate(Close),
}

/// Serves the link until it ends; why it ended.
async fn run(
    relay: &Relay,
    ws: &mut Ws,
    rx: &mut mpsc::Receiver<LinkCmd>,
    (who, conn): (&Who, ConnId),
    fate: &mut Watch,
) -> Close {
    let mut live = Liveness::new(relay.settings.liveness, relay.ticks.now());
    let mut phase = relay.phase.subscribe();
    let write = Duration::from_millis(relay.settings.liveness.silence.millis());
    loop {
        if *phase.borrow_and_update() != Phase::Serving {
            let delay = relay.presence.restart_delay(relay.settings.restart_spread);
            let _sent = send(ws, Message::text(restarting_frame(delay)), write).await;
            return Close::Restarting;
        }
        let event = next(relay, ws, rx, (&mut phase, fate), live.next_due()).await;
        let step = match event {
            Event::Read(Some(Ok(Message::Text(text)))) => {
                live.heard(relay.ticks.now());
                on_text(relay, (who, conn), &text).await
            }
            other @ (Event::Phase
            | Event::Cmd(_)
            | Event::Read(_)
            | Event::Due
            | Event::Fate(_)) => react(relay, &mut live, other),
        };
        if let Some(why) = act(ws, step, write).await {
            return why;
        }
    }
}

/// Waits for the next thing on the link.
async fn next(
    relay: &Relay,
    ws: &mut Ws,
    rx: &mut mpsc::Receiver<LinkCmd>,
    (phase, fate): (&mut watch::Receiver<Phase>, &mut Watch),
    due: Moment,
) -> Event {
    tokio::select! {
        _ = phase.changed() => Event::Phase,
        why = fate.ended(relay) => Event::Fate(why),
        cmd = rx.recv() => Event::Cmd(cmd),
        read = ws.next() => Event::Read(read),
        () = until(relay.ticks.as_ref(), due) => Event::Due,
    }
}

/// What the link does about `event`.
fn react(relay: &Relay, live: &mut Liveness, event: Event) -> Step {
    match event {
        Event::Phase => Step::Nothing,
        Event::Cmd(Some(LinkCmd::Open(id))) => Step::Send(Message::text(open_frame(&id))),
        Event::Cmd(Some(LinkCmd::Throttled(span))) => {
            Step::Send(Message::text(throttled_frame(span)))
        }
        Event::Cmd(Some(LinkCmd::Text(frame))) => Step::Send(Message::text(frame)),
        Event::Cmd(Some(LinkCmd::Replaced) | None) => Step::End(Close::Replaced),
        Event::Fate(why) => Step::End(why),
        Event::Read(read) => heard(live, relay, read),
        Event::Due => due(relay, live),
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
