//! Full-duplex reader and writer loops for a paired stream (`pump.rs`): each end runs an
//! independent reader and writer so a slow consumer in one direction cannot head-of-line block
//! the reverse direction, control pings/pongs, `4410`/`4401` events, or `Phase::Closing`.

use crate::fate::Watch;
use crate::pump::{Bye, Ends, ends};
use crate::relay::{LinkCmd, Phase, Relay};
use crate::socket::{Ws, until};
use futures_util::StreamExt as _;
use futures_util::stream::SplitStream;
use relay_domain::{Bucket, Close, DeviceId, Due, Liveness, Moment, Pace, Passed};
use std::sync::{Arc, Mutex};
use tokio::sync::{mpsc, watch};
use tokio_tungstenite::tungstenite::error::{CapacityError, Error};
use tokio_tungstenite::tungstenite::{Bytes, Message};

/// Data queued from one side's reader to the opposite side's writer.
pub(crate) enum Outbound {
    Binary(Bytes),
    /// Normal/passed close queued after preceding binary frames so they flush in order first.
    Finish(Box<Ends>),
}

/// Control actions queued for a side's own sink without waiting behind peer data frames.
pub(crate) enum Ctrl {
    Ping,
    Flush,
}

/// Per-side state owned by its reader half.
pub(crate) struct Side {
    pub(crate) device: DeviceId,
    pub(crate) fate: Watch,
    pub(crate) live: Liveness,
    pub(crate) bucket: Arc<Mutex<Bucket>>,
    pub(crate) paused: Option<Moment>,
    pub(crate) is_a: bool,
}

impl Side {
    const fn order(&self, from: Bye, to: Bye) -> Ends {
        if self.is_a { (from, to) } else { (to, from) }
    }

    fn next_due(&self) -> Moment {
        self.paused
            .map_or_else(|| self.live.next_due(), |p| p.min(self.live.next_due()))
    }
}

/// Records the first ending reason and wakes all four halves immediately.
pub(crate) fn signal_stop(tx: &watch::Sender<Option<Ends>>, reason: Ends) {
    tx.send_if_modified(|cur| {
        if cur.is_none() {
            *cur = Some(reason);
            true
        } else {
            false
        }
    });
}

/// What woke one side's reader half.
enum ReadWake {
    Stopped,
    Phase,
    Fate(Close),
    Due,
    Frame(Option<Result<Message, Error>>),
}

/// Reads from one side, pacing via its own bucket and forwarding into the opposite side's queue.
pub(crate) async fn read_loop(
    relay: &Relay,
    mut stream: SplitStream<Ws>,
    mut side: Side,
    (tx_peer, tx_self): (mpsc::Sender<Outbound>, mpsc::Sender<Ctrl>),
    (stop_tx, mut stop_rx): (&watch::Sender<Option<Ends>>, watch::Receiver<Option<Ends>>),
) -> SplitStream<Ws> {
    let mut phase = relay.phase.subscribe();
    while stop_rx.borrow_and_update().is_none() {
        if *phase.borrow_and_update() == Phase::Closing {
            signal_stop(stop_tx, ends(Close::Restarting, Close::Restarting));
            break;
        }
        let wake = next_read(relay, &mut stream, &mut side, (&mut phase, &mut stop_rx)).await;
        let keep_going = match wake {
            ReadWake::Stopped => false,
            ReadWake::Phase => true,
            ReadWake::Fate(why) => {
                signal_stop(
                    stop_tx,
                    side.order(Bye::Relay(why), Bye::Relay(Close::Normal)),
                );
                false
            }
            ReadWake::Due => on_due(relay, &mut side, &tx_self, stop_tx),
            ReadWake::Frame(read) => {
                on_read(
                    relay,
                    &mut side,
                    read,
                    (&tx_peer, &tx_self),
                    (&mut phase, stop_tx, &mut stop_rx),
                )
                .await
            }
        };
        if !keep_going {
            break;
        }
    }
    stream
}

async fn next_read(
    relay: &Relay,
    stream: &mut SplitStream<Ws>,
    side: &mut Side,
    (phase, stop_rx): (
        &mut watch::Receiver<Phase>,
        &mut watch::Receiver<Option<Ends>>,
    ),
) -> ReadWake {
    let due = side.next_due();
    let readable = side.paused.is_none();
    tokio::select! {
        _ = stop_rx.changed() => ReadWake::Stopped,
        _ = phase.changed() => ReadWake::Phase,
        why = side.fate.ended(relay) => ReadWake::Fate(why),
        () = until(relay.ticks.as_ref(), due) => ReadWake::Due,
        read = stream.next(), if readable => ReadWake::Frame(read),
    }
}

/// Handles a liveness or unpause moment; returns false when the side went silent.
fn on_due(
    relay: &Relay,
    side: &mut Side,
    tx_self: &mpsc::Sender<Ctrl>,
    stop_tx: &watch::Sender<Option<Ends>>,
) -> bool {
    let now = relay.ticks.now();
    if side.paused.is_some_and(|p| p.has_passed(now)) {
        side.paused = None;
    }
    match side.live.due(now) {
        Some(Due::Ping) => {
            let _queued = tx_self.try_send(Ctrl::Ping);
            true
        }
        Some(Due::Silent) => {
            signal_stop(stop_tx, ends(Close::Silent, Close::Silent));
            false
        }
        None => true,
    }
}

/// Handles one read from `stream`; returns false when the reader loop should exit.
async fn on_read(
    relay: &Relay,
    side: &mut Side,
    read: Option<Result<Message, Error>>,
    (tx_peer, tx_self): (&mpsc::Sender<Outbound>, &mpsc::Sender<Ctrl>),
    ctrl: (
        &mut watch::Receiver<Phase>,
        &watch::Sender<Option<Ends>>,
        &mut watch::Receiver<Option<Ends>>,
    ),
) -> bool {
    let stop_tx = ctrl.1;
    match read {
        Some(Ok(Message::Binary(data))) => forward_binary(relay, side, data, tx_peer, ctrl).await,
        Some(Ok(Message::Text(_))) => {
            signal_stop(
                stop_tx,
                side.order(Bye::Relay(Close::BinaryOnly), Bye::Relay(Close::Normal)),
            );
            false
        }
        Some(Ok(Message::Close(Some(frame))))
            if let Some(passed) = Passed::new(u16::from(frame.code), &frame.reason) =>
        {
            let why = side.order(Bye::Relay(Close::Normal), Bye::Passed(passed));
            queue_raced(relay, side, tx_peer, Outbound::Finish(Box::new(why)), ctrl).await;
            false
        }
        Some(Ok(Message::Close(_))) | None => {
            let why = ends(Close::Normal, Close::Normal);
            queue_raced(relay, side, tx_peer, Outbound::Finish(Box::new(why)), ctrl).await;
            false
        }
        Some(Ok(Message::Ping(_))) => {
            side.live.heard(relay.ticks.now());
            let _queued = tx_self.try_send(Ctrl::Flush);
            true
        }
        Some(Ok(Message::Pong(_) | Message::Frame(_))) => {
            side.live.heard(relay.ticks.now());
            true
        }
        Some(Err(Error::Capacity(CapacityError::MessageTooLong { .. }))) => {
            signal_stop(
                stop_tx,
                side.order(Bye::Relay(Close::TooLarge), Bye::Relay(Close::Normal)),
            );
            false
        }
        Some(Err(_)) => {
            signal_stop(stop_tx, ends(Close::Normal, Close::Normal));
            false
        }
    }
}

/// Accounts a binary frame against the side's bucket and queues it to the peer's writer.
async fn forward_binary(
    relay: &Relay,
    side: &mut Side,
    data: Bytes,
    tx_peer: &mpsc::Sender<Outbound>,
    ctrl: (
        &mut watch::Receiver<Phase>,
        &watch::Sender<Option<Ends>>,
        &mut watch::Receiver<Option<Ends>>,
    ),
) -> bool {
    side.live.heard(relay.ticks.now());
    let length = data.len();
    let pace = relay.presence.pace_bucket(&side.bucket, length);
    if !queue_raced(relay, side, tx_peer, Outbound::Binary(data), ctrl).await {
        return false;
    }
    relay.metrics.carried(length);
    if let Pace::Wait { span, notice } = pace {
        side.paused = Some(relay.ticks.now().after(span));
        if notice && let Some(link) = relay.presence.link_of(&side.device) {
            let _told = link.try_send(LinkCmd::Throttled(span));
        }
    }
    true
}

/// Enqueues `item` toward the peer writer while still racing against `stop`, `phase` and `fate`.
async fn queue_raced(
    relay: &Relay,
    side: &mut Side,
    tx_peer: &mpsc::Sender<Outbound>,
    item: Outbound,
    (phase, stop_tx, stop_rx): (
        &mut watch::Receiver<Phase>,
        &watch::Sender<Option<Ends>>,
        &mut watch::Receiver<Option<Ends>>,
    ),
) -> bool {
    let fallback = match &item {
        Outbound::Finish(why) => **why,
        Outbound::Binary(_) => ends(Close::Normal, Close::Normal),
    };
    loop {
        if *phase.borrow_and_update() == Phase::Closing {
            signal_stop(stop_tx, ends(Close::Restarting, Close::Restarting));
            return false;
        }
        tokio::select! {
            biased;
            _ = stop_rx.changed() => return false,
            _ = phase.changed() => {}
            why = side.fate.ended(relay) => {
                signal_stop(stop_tx, side.order(Bye::Relay(why), Bye::Relay(Close::Normal)));
                return false;
            }
            permit = tx_peer.reserve() => {
                if let Ok(permit) = permit {
                    permit.send(item);
                    return true;
                }
                signal_stop(stop_tx, fallback);
                return false;
            }
        }
    }
}
