//! A page's enrolment socket, `/v1/enroll` (docs/RELAY.md, "Pages"): opened with a ticket and
//! proven as every socket, it carries the page's own enrolment and nothing else. The page sends
//! `req`, then `rev` once a device accepted, or `cancel`; the relay sends it `acc`, `done` or
//! `cancel`, passed as a new machine's are (`enroll.rs`). A step that is not the page's, not for
//! its own request, or out of turn, a second request, a binary frame or any other frame closes
//! it `4400 enroll`; a frame past `max_frame` closes `1008`; silence ends it `1001`; drain ends
//! it `1012`; a store outage closes `1013`.

use crate::enroll::pass;
use crate::fate::Watch;
use crate::held::HeldWs;
use crate::link::due as liveness_due;
use crate::relay::{LinkCmd, Phase, Relay, Who};
use crate::socket::{Step as Act, Ws, act, until};
use crate::trail;
use futures_util::StreamExt as _;
use relay_application::Changed;
use relay_domain::{Close, ConnId, DeviceId, Liveness, Moment, Rid, Span};
use relay_wire::{LinkFrame, Step, read_held, read_link_frame};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;
use tokio::sync::{mpsc, watch};
use tokio_tungstenite::tungstenite::error::CapacityError;
use tokio_tungstenite::tungstenite::{Error as WsError, Message};

/// How many frames may wait for one page.
const QUEUE: usize = 16;

/// The pages' enrolment sockets, by device.
#[derive(Default)]
pub(crate) struct PageSockets(Mutex<BTreeMap<DeviceId, (ConnId, mpsc::Sender<LinkCmd>)>>);

impl PageSockets {
    /// Where the steps for `device`'s page go, while its socket is open.
    pub(crate) fn of(&self, device: &DeviceId) -> Option<mpsc::Sender<LinkCmd>> {
        self.lock().get(device).map(|(_, tx)| tx.clone())
    }

    fn hold(&self, device: &DeviceId, conn: ConnId, tx: mpsc::Sender<LinkCmd>) {
        self.lock().insert(device.clone(), (conn, tx));
    }

    /// The socket `conn` of `device` ended; a newer one keeps its place.
    fn leave(&self, device: &DeviceId, conn: ConnId) {
        let mut all = self.lock();
        if all.get(device).is_some_and(|(held, _)| *held == conn) {
            all.remove(device);
        }
    }

    fn lock(
        &self,
    ) -> std::sync::MutexGuard<'_, BTreeMap<DeviceId, (ConnId, mpsc::Sender<LinkCmd>)>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Where the page's enrolment stands.
#[derive(Default)]
struct Turn {
    /// Its request, once it made one.
    rid: Option<Rid>,
    /// Whether a device accepted it.
    accepted: bool,
    /// When the request's deadline comes, as `held` or the `acc` told it.
    due: Option<Moment>,
    /// Whether the enrolment ended (`done` or a `cancel`, either side).
    ended: bool,
}

impl Turn {
    /// Whether the page may send `step` now.
    fn allows(&self, step: &Step) -> bool {
        match step {
            Step::Request(_) => self.rid.is_none(),
            Step::Reveal { rid, .. } => self.rid == Some(*rid) && self.accepted,
            Step::Cancel { rid, .. } => self.rid == Some(*rid),
            Step::Accept { .. } | Step::Done { .. } => false,
        }
    }
}

/// Serves a page's proven enrolment socket.
pub(crate) async fn serve(relay: Arc<Relay>, mut ws: HeldWs, who: Who) {
    let (tx, mut rx) = mpsc::channel(QUEUE);
    let conn = relay.presence.conn();
    let device = &who.proven.device;
    relay.page_sockets.hold(device, conn, tx);
    let mut turn = Turn::default();
    let fate = ws.take_grant();
    let why = run(&relay, &mut ws.ws, &who, fate, (&mut rx, &mut turn)).await;
    relay.page_sockets.leave(device, conn);
    trail::page_enrol_ended(device, why);
    ws.close(why).await;
}

/// What came next on a page's socket.
enum Event {
    /// Relay phase changed.
    Phase,
    /// The page sent something, or its socket ended.
    Said(Option<Result<Message, WsError>>),
    /// The relay passes a frame.
    Told(Option<LinkCmd>),
    /// The request's deadline or a liveness moment came.
    Due,
    /// The device was removed, or its token ended.
    Fate(Close),
}

/// The socket's life: the page's steps and the relay's, until one ends it.
async fn run(
    relay: &Relay,
    ws: &mut Ws,
    who: &Who,
    grant: Option<Watch>,
    (rx, turn): (&mut mpsc::Receiver<LinkCmd>, &mut Turn),
) -> Close {
    let within = Duration::from_millis(relay.settings.hello.millis());
    let (account, device) = (&who.proven.account, &who.proven.device);
    let mut fate =
        grant.unwrap_or_else(|| relay.fates.watch(account, device, Some(who.admitted.exp)));
    let mut live = Liveness::new(relay.settings.liveness, relay.ticks.now());
    let mut phase = relay.phase.subscribe();
    loop {
        if *phase.borrow_and_update() != Phase::Serving {
            return Close::Restarting;
        }
        let wake = turn
            .due
            .map_or_else(|| live.next_due(), |d| d.min(live.next_due()));
        let event = next(relay, ws, (rx, &mut fate, &mut phase), wake).await;
        if let Some(why) = handle_event(relay, ws, who, (turn, &mut live), event, within).await {
            return why;
        }
    }
}

async fn handle_event(
    relay: &Relay,
    ws: &mut Ws,
    who: &Who,
    (turn, live): (&mut Turn, &mut Liveness),
    event: Event,
    within: Duration,
) -> Option<Close> {
    match event {
        Event::Said(said) => {
            if matches!(said, Some(Ok(_))) {
                live.heard(relay.ticks.now());
            }
            let step = page_message(relay, who, turn, said).await;
            act(ws, step, within)
                .await
                .or_else(|| turn.ended.then_some(Close::Normal))
        }
        Event::Told(Some(LinkCmd::Text(frame))) => relay_said(relay, ws, turn, frame, within).await,
        Event::Phase | Event::Told(_) => None,
        Event::Due => on_due(relay, ws, who, turn, live, within).await,
        Event::Fate(why) => Some(why),
    }
}

/// Waits for the next thing on the socket.
async fn next(
    relay: &Relay,
    ws: &mut Ws,
    (rx, fate, phase): (
        &mut mpsc::Receiver<LinkCmd>,
        &mut Watch,
        &mut watch::Receiver<Phase>,
    ),
    wake: Moment,
) -> Event {
    tokio::select! {
        _ = phase.changed() => Event::Phase,
        said = ws.next() => Event::Said(said),
        told = rx.recv() => Event::Told(told),
        () = until(relay.ticks.as_ref(), wake) => Event::Due,
        why = fate.ended(relay) => Event::Fate(why),
    }
}

/// Checks both the enrolment request deadline and socket liveness.
async fn on_due(
    relay: &Relay,
    ws: &mut Ws,
    who: &Who,
    turn: &mut Turn,
    live: &mut Liveness,
    within: Duration,
) -> Option<Close> {
    let now = relay.ticks.now();
    if turn.due.is_some_and(|d| d.has_passed(now))
        && let Some(why) = due(relay, who, turn).await
    {
        return Some(why);
    }
    let step = liveness_due(relay, live);
    act(ws, step, within).await
}

/// What the socket does about what the page sent: a text frame is its step, a binary one `4400`,
/// a frame over `max_frame` `1008`, a ping is answered, a close or other error ends the socket.
async fn page_message(
    relay: &Relay,
    who: &Who,
    turn: &mut Turn,
    said: Option<Result<Message, WsError>>,
) -> Act {
    let step = match said {
        Some(Ok(Message::Text(text))) => page_said(relay, who, turn, &text).await,
        Some(Ok(Message::Ping(_))) => Ok(Act::Flush),
        Some(Ok(Message::Pong(_) | Message::Frame(_))) => Ok(Act::Nothing),
        Some(Ok(Message::Binary(_))) => Err(Close::Enroll),
        Some(Err(WsError::Capacity(CapacityError::MessageTooLong { .. }))) => Err(Close::TooLarge),
        Some(Ok(Message::Close(_)) | Err(_)) | None => Err(Close::Normal),
    };
    step.unwrap_or_else(Act::End)
}

/// The request's deadline came: the store judges it; a request that lapsed is told to both sides
/// (the page's `cancel timeout` comes through its queue); a store outage closes `1013`.
async fn due(relay: &Relay, who: &Who, turn: &mut Turn) -> Option<Close> {
    turn.due = None;
    let rid = turn.rid?;
    let judged = relay
        .enrolling
        .change(&who.proven.account, &rid, |_, _, _| Ok(()));
    match judged.await {
        Ok(Changed::Lapsed(e)) => match crate::trust::state(relay, &who.proven.account).await {
            Ok(state) => {
                crate::enroll_tell::tell_end(relay, &state, &who.proven.account, &e, None);
                None
            }
            Err(why) => Some(why),
        },
        Ok(Changed::Taken(e) | Changed::Refused(_, e)) => {
            let left = crate::enroll_tell::left_ms(&e, relay.enrolling.now());
            turn.due = (e.ending.is_none())
                .then(|| relay.ticks.now().after(Span::from_millis(left.max(1000))));
            None
        }
        Ok(Changed::Unknown) => Some(Close::Normal),
        Err(_down) => Some(Close::Unavailable),
    }
}

/// A frame the page said: passed on when it is its own step in its turn, else `4400 enroll`.
async fn page_said(relay: &Relay, who: &Who, turn: &mut Turn, text: &str) -> Result<Act, Close> {
    let Some(LinkFrame::Enroll(step)) = read_link_frame(text) else {
        return Err(Close::Enroll);
    };
    if !turn.allows(&step) {
        return Err(Close::Enroll);
    }
    if !pass(relay, who, &step).await? {
        return Err(Close::Enroll);
    }
    match &step {
        Step::Request(request) => turn.rid = Some(request.rid),
        Step::Cancel { .. } => turn.ended = true,
        Step::Reveal { .. } | Step::Accept { .. } | Step::Done { .. } => {}
    }
    Ok(if turn.ended {
        Act::End(Close::Normal)
    } else {
        Act::Nothing
    })
}

/// A step the relay passes to the page: sent, then the socket closed after a `done` or a `cancel`.
async fn relay_said(
    relay: &Relay,
    ws: &mut Ws,
    turn: &mut Turn,
    frame: String,
    within: Duration,
) -> Option<Close> {
    let step = read_link_frame(&frame);
    let frame_copy = frame.clone();
    if let Some(why) = act(ws, Act::Send(Message::text(frame)), within).await {
        return Some(why);
    }
    if let Some((stage, left)) = read_held(&frame_copy) {
        turn.accepted = stage != "waiting";
        turn.due = Some(relay.ticks.now().after(Span::from_millis(left.max(1000))));
        return None;
    }
    match step {
        Some(LinkFrame::Enroll(Step::Accept { .. })) => {
            turn.accepted = true;
            turn.due = Some(relay.ticks.now().after(relay.settings.enroll.reveal));
            None
        }
        Some(LinkFrame::Enroll(Step::Done { .. } | Step::Cancel { .. })) => {
            turn.ended = true;
            Some(Close::Normal)
        }
        _ => None,
    }
}
