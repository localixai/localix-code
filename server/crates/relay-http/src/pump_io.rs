//! One direction of a paired stream (`pump.rs`; docs/RELAY.md, "Streams", "Liveness", "Limits"):
//! it reads its own end's socket and writes the other end's, so a slow reader holds back only the
//! bytes going to it and the other direction runs on. Nothing on a frame's path arms a timer or
//! registers a wait anew (each took a runtime-wide lock per frame, docs/CAPACITY.md): one timer
//! per direction stays armed for the earliest moment its end has (a ping, the silence, a
//! throttle's end, the token's deadline) and is armed again only when it fires or a moment comes
//! sooner; the waits on the stream's stop, the relay's phase and the end's fate are one future
//! kept across frames. What is read is fed to the other socket and flushed once nothing more is
//! ready; a write that does not finish at once is raced with the stop and bounded by the silence.

use crate::fate::Watch;
use crate::pump::{Bye, Ends, ends};
use crate::pump_flow::Flow;
use crate::relay::{Phase, Relay};
use crate::socket::Ws;
use futures_util::stream::{SplitSink, SplitStream};
use futures_util::{SinkExt as _, StreamExt as _};
use relay_domain::{Bucket, Close, DeviceId, Liveness, Moment};
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::task::Poll;
use std::time::Duration;
use tokio::sync::{Notify, watch};
use tokio_tungstenite::tungstenite::error::Error;
use tokio_tungstenite::tungstenite::{Bytes, Message};

/// The stream's stop: the first reason either direction found, which ends both.
pub(crate) type Stop = watch::Sender<Option<Ends>>;
pub(crate) type Stopped = watch::Receiver<Option<Ends>>;

/// What an end asks of the direction that writes its socket: a ping, or a flush for the pong the
/// library queued when the end's ping was read.
#[derive(Default)]
pub(crate) struct Poke {
    ping: AtomicBool,
    notify: Notify,
}

impl Poke {
    pub(crate) fn ping(&self) {
        self.ping.store(true, Ordering::Release);
        self.notify.notify_one();
    }

    pub(crate) fn flush(&self) {
        self.notify.notify_one();
    }
}

/// One end, as the direction that reads it keeps it.
pub(crate) struct Side {
    pub(crate) device: DeviceId,
    pub(crate) fate: Watch,
    pub(crate) live: Liveness,
    pub(crate) bucket: Arc<Mutex<Bucket>>,
    pub(crate) is_a: bool,
}

/// Why the frame loop handed back to the direction's outer loop.
pub(crate) enum Woke {
    /// The stop, the phase or the fate changed.
    Changed,
    /// The other end asked for a ping or a flush.
    Poked,
    /// The end's deadline may have come.
    Deadline,
    /// The stream ends.
    End(Box<Ends>),
}

/// Why a direction stops before its next frame.
enum Halt {
    /// The stream stopped already.
    Stopped,
    /// For this reason, found now.
    Because(Box<Ends>),
}

/// Reads `from` (this side's end) and writes `to` (the other end's socket) until the stream
/// stops; gives both halves back for the closing handshake. `pokes` are this end's requests to
/// the other direction and the other end's requests to this one.
pub(crate) async fn carry(
    relay: &Relay,
    (mut from, mut to): (SplitStream<Ws>, SplitSink<Ws, Message>),
    side: Side,
    (raise, serve): (&Poke, &Poke),
    (stop, stopped): (&Stop, Stopped),
    within: Duration,
) -> (SplitStream<Ws>, SplitSink<Ws, Message>) {
    let Side {
        device,
        mut fate,
        live,
        bucket,
        is_a,
    } = side;
    let mut flow = Flow::new(relay, (device, live, bucket, is_a), raise, within);
    let mut phase = relay.phase.subscribe();
    let (mut watched, mut writing) = (stopped.clone(), stopped);
    loop {
        if let Some(halt) = halted(&flow, &mut fate, &mut phase, &mut watched) {
            if let Halt::Because(why) = halt {
                signal_stop(stop, *why);
            }
            break;
        }
        let due = fate.due(relay);
        let woke = {
            let kept = kept_wait(&mut watched, &mut phase, &mut fate, serve);
            tokio::pin!(kept);
            frames(&mut flow, (&mut from, &mut to), kept, (due, &mut writing)).await
        };
        let ended = match woke {
            Woke::Changed => None,
            Woke::Poked => serve_poke(&mut to, serve, &flow, &mut writing).await,
            Woke::Deadline => expired(relay, &fate, &flow),
            Woke::End(why) => Some(*why),
        };
        if let Some(why) = ended {
            signal_stop(stop, why);
            break;
        }
    }
    (from, to)
}

/// Whether the direction stops before its next frame, and why.
fn halted(
    flow: &Flow<'_>,
    fate: &mut Watch,
    phase: &mut watch::Receiver<Phase>,
    watched: &mut Stopped,
) -> Option<Halt> {
    if watched.borrow_and_update().is_some() {
        return Some(Halt::Stopped);
    }
    if *phase.borrow_and_update() == Phase::Closing {
        let why = ends(Close::Restarting, Close::Restarting);
        return Some(Halt::Because(Box::new(why)));
    }
    let why = fate.verdict()?;
    let why = flow.order(Bye::Relay(why), Bye::Relay(Close::Normal));
    Some(Halt::Because(Box::new(why)))
}

/// The one wait kept across frames: the stop, the phase, the fate, or a poke from the other end.
async fn kept_wait(
    watched: &mut Stopped,
    phase: &mut watch::Receiver<Phase>,
    fate: &mut Watch,
    serve: &Poke,
) -> Woke {
    tokio::select! {
        biased;
        _ = watched.changed() => Woke::Changed,
        _ = phase.changed() => Woke::Changed,
        () = fate.changed() => Woke::Changed,
        () = serve.notify.notified() => Woke::Poked,
    }
}

/// Carries frames until the kept wait resolves, the timer finds something due, or the stream ends.
async fn frames<K: Future<Output = Woke>>(
    flow: &mut Flow<'_>,
    (from, to): (&mut SplitStream<Ws>, &mut SplitSink<Ws, Message>),
    mut kept: Pin<&mut K>,
    (due, writing): (Option<Moment>, &mut Stopped),
) -> Woke {
    loop {
        flow.arm(due);
        tokio::select! {
            biased;
            woke = &mut kept => return woke,
            () = &mut flow.timer, if flow.armed.is_some() => {
                flow.armed = None;
                if let Some(woke) = flow.on_due(due) {
                    return woke;
                }
            }
            read = from.next(), if flow.paused.is_none() => {
                if let Some(why) = flow.batch(read, from, to, writing).await {
                    return Woke::End(Box::new(why));
                }
            }
        }
    }
}

/// Pings and flushes the other end's socket as it asked.
async fn serve_poke(
    to: &mut SplitSink<Ws, Message>,
    serve: &Poke,
    flow: &Flow<'_>,
    writing: &mut Stopped,
) -> Option<Ends> {
    let pinged = !serve.ping.swap(false, Ordering::AcqRel)
        || bounded(to.feed(Message::Ping(Bytes::new())), flow.within, writing).await;
    let flushed = pinged && bounded(to.flush(), flow.within, writing).await;
    (!flushed).then(|| ends(Close::Normal, Close::Normal))
}

/// Whether the end's deadline has come and still stands (a renewal moves it).
fn expired(relay: &Relay, fate: &Watch, flow: &Flow<'_>) -> Option<Ends> {
    let now = relay.ticks.now();
    let passed = fate.due(relay).is_some_and(|due| due.has_passed(now));
    passed.then(|| flow.order(Bye::Relay(Close::Expired), Bye::Relay(Close::Normal)))
}

/// Runs a write: at once when the socket takes it, else raced with the stop and bounded by
/// `within`; whether it was written.
pub(crate) async fn bounded<F>(op: F, within: Duration, writing: &mut Stopped) -> bool
where
    F: Future<Output = Result<(), Error>>,
{
    tokio::pin!(op);
    // Polled once in this task's own context: a socket with room takes it with no wait set up.
    let first = std::future::poll_fn(|cx| Poll::Ready(op.as_mut().poll(cx))).await;
    if let Poll::Ready(done) = first {
        return done.is_ok();
    }
    tokio::select! {
        biased;
        _ = writing.changed() => false,
        done = tokio::time::timeout(within, op) => matches!(done, Ok(Ok(()))),
    }
}

/// Records the first ending reason; the other direction's kept wait wakes on it.
pub(crate) fn signal_stop(tx: &Stop, reason: Ends) {
    tx.send_if_modified(|cur| {
        if cur.is_none() {
            *cur = Some(reason);
            true
        } else {
            false
        }
    });
}
