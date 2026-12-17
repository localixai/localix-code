//! A paired stream (docs/RELAY.md, "Streams"): binary frames pass both ways unchanged and in
//! order over split full-duplex WebSockets (`pump_io.rs`) so a slow consumer in one direction
//! cannot head-of-line block the reverse direction, pings, `4410`/`4401` events, or
//! `Phase::Closing`. Each sender paces against its own per-device `Arc<Mutex<Bucket>>`, and both
//! ends keep their `HeldWs` guards alive until the closing handshake finishes.

use crate::held::HeldWs;
use crate::pump_io::{Ctrl, Outbound, Side, read_loop, signal_stop};
use crate::relay::Relay;
use crate::socket::{Ws, close, close_as, send, write_raced};
use crate::trail;
use futures_util::stream::SplitSink;
use futures_util::{SinkExt as _, StreamExt as _};
use relay_domain::{Admission, ClientWord, Close, DeviceId, Liveness, Passed, Sub};
use relay_wire::client_frame;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{mpsc, watch};
use tokio_tungstenite::tungstenite::{Bytes, Message};

/// How many binary frames may queue toward one sink before backpressure pauses the peer reader.
const OUTBOUND_QUEUE: usize = 32;
/// How many control frames (pings/flushes) may queue toward one sink independently of data.
const CTRL_QUEUE: usize = 4;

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
    let (ws_a, guard_a) = client.socket.into_parts();
    let (ws_b, guard_b) = machine.socket.into_parts();
    let now = relay.ticks.now();
    // A stream to a machine that admits by the account was not let in by the log: a removal
    // from the log ends neither end (docs/RELAY.md, "Admission by the account").
    let heeds = relay
        .presence
        .admission_of(account, &machine.device)
        .is_none_or(Admission::heeds_log);
    let side_a = make_side(
        &relay,
        account,
        (client.device, client.exp),
        (heeds, now),
        true,
    );
    let side_b = make_side(
        &relay,
        account,
        (machine.device, machine.exp),
        (heeds, now),
        false,
    );
    let (dev_a, dev_b) = (side_a.device.clone(), side_b.device.clone());
    let ((why_a, why_b), ws_a, ws_b) = if told {
        run(&relay, (ws_a, side_a), (ws_b, side_b)).await
    } else {
        (ends(Close::Normal, Close::Normal), Some(ws_a), Some(ws_b))
    };
    relay.presence.release(&dev_b, &dev_a);
    relay.metrics.stream(false);
    trail::stream_ended(&dev_a, &dev_b, why_a.why());
    close_both((ws_a, why_a), (ws_b, why_b)).await;
    drop((guard_a, guard_b));
}

fn make_side(
    relay: &Relay,
    account: &Sub,
    (device, exp): (DeviceId, Option<u64>),
    (heeds, now): (bool, relay_domain::Moment),
    is_a: bool,
) -> Side {
    Side {
        fate: relay.fates.watch(account, &device, exp).heeding(heeds),
        bucket: relay.presence.bucket(&device),
        device,
        live: Liveness::new(relay.settings.liveness, now),
        paused: None,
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
    let member = match word {
        ClientWord::Unsaid => return true,
        ClientWord::Member => true,
        ClientWord::Guest => false,
    };
    let frame = Message::text(client_frame(member));
    let write = Duration::from_millis(relay.settings.liveness.silence.millis());
    send(&mut machine.socket.ws, frame, write).await
}

/// Runs both reader and writer halves concurrently, then reunites the WebSockets to close cleanly.
async fn run(
    relay: &Relay,
    (ws_a, side_a): (Ws, Side),
    (ws_b, side_b): (Ws, Side),
) -> (Ends, Option<Ws>, Option<Ws>) {
    let write_deadline = Duration::from_millis(relay.settings.liveness.silence.millis());
    let (sink_a, stream_a) = ws_a.split();
    let (sink_b, stream_b) = ws_b.split();
    let (tx_data_b, rx_data_b) = mpsc::channel(OUTBOUND_QUEUE);
    let (tx_data_a, rx_data_a) = mpsc::channel(OUTBOUND_QUEUE);
    let (tx_ctrl_a, rx_ctrl_a) = mpsc::channel(CTRL_QUEUE);
    let (tx_ctrl_b, rx_ctrl_b) = mpsc::channel(CTRL_QUEUE);
    let (stop_tx, stop_rx) = watch::channel(None);
    let (stream_a, stream_b, sink_a, sink_b) = tokio::join!(
        read_loop(
            relay,
            stream_a,
            side_a,
            (tx_data_b, tx_ctrl_a),
            (&stop_tx, stop_rx.clone())
        ),
        read_loop(
            relay,
            stream_b,
            side_b,
            (tx_data_a, tx_ctrl_b),
            (&stop_tx, stop_rx.clone())
        ),
        write_loop(
            sink_a,
            (rx_data_a, rx_ctrl_a),
            write_deadline,
            (&stop_tx, stop_rx.clone())
        ),
        write_loop(
            sink_b,
            (rx_data_b, rx_ctrl_b),
            write_deadline,
            (&stop_tx, stop_rx.clone())
        ),
    );
    let why = (*stop_rx.borrow()).unwrap_or_else(|| ends(Close::Normal, Close::Normal));
    (
        why,
        sink_a.reunite(stream_a).ok(),
        sink_b.reunite(stream_b).ok(),
    )
}

/// What woke one sink writer.
enum WriteWake {
    Stopped,
    Ctrl(Option<Ctrl>),
    Out(Option<Outbound>),
}

/// Drains control and data frames to one sink, racing every write against `stop_rx` and `deadline`.
async fn write_loop(
    mut sink: SplitSink<Ws, Message>,
    (mut rx_data, mut rx_ctrl): (mpsc::Receiver<Outbound>, mpsc::Receiver<Ctrl>),
    deadline: Duration,
    (stop_tx, mut stop_rx): (&watch::Sender<Option<Ends>>, watch::Receiver<Option<Ends>>),
) -> SplitSink<Ws, Message> {
    let (mut ctrl_open, mut data_open) = (true, true);
    while stop_rx.borrow_and_update().is_none() && (ctrl_open || data_open) {
        let wake = next_write(
            &mut stop_rx,
            (&mut rx_ctrl, ctrl_open),
            (&mut rx_data, data_open),
        )
        .await;
        match wake {
            WriteWake::Stopped => break,
            WriteWake::Ctrl(None) => ctrl_open = false,
            WriteWake::Out(None) => data_open = false,
            WriteWake::Ctrl(Some(ctrl)) => {
                if !write_ctrl(&mut sink, ctrl, deadline, &mut stop_rx).await {
                    signal_stop(stop_tx, ends(Close::Normal, Close::Normal));
                    break;
                }
            }
            WriteWake::Out(Some(out)) => {
                if !write_out(&mut sink, out, deadline, (stop_tx, &mut stop_rx)).await {
                    break;
                }
            }
        }
    }
    sink
}

async fn next_write(
    stop_rx: &mut watch::Receiver<Option<Ends>>,
    (rx_ctrl, ctrl_open): (&mut mpsc::Receiver<Ctrl>, bool),
    (rx_data, data_open): (&mut mpsc::Receiver<Outbound>, bool),
) -> WriteWake {
    tokio::select! {
        biased;
        _ = stop_rx.changed() => WriteWake::Stopped,
        ctrl = rx_ctrl.recv(), if ctrl_open => WriteWake::Ctrl(ctrl),
        out = rx_data.recv(), if data_open => WriteWake::Out(out),
    }
}

async fn write_ctrl(
    sink: &mut SplitSink<Ws, Message>,
    ctrl: Ctrl,
    deadline: Duration,
    stop_rx: &mut watch::Receiver<Option<Ends>>,
) -> bool {
    match ctrl {
        Ctrl::Ping => write_raced(sink.send(Message::Ping(Bytes::new())), deadline, stop_rx).await,
        Ctrl::Flush => write_raced(sink.flush(), deadline, stop_rx).await,
    }
}

async fn write_out(
    sink: &mut SplitSink<Ws, Message>,
    out: Outbound,
    deadline: Duration,
    (stop_tx, stop_rx): (
        &watch::Sender<Option<Ends>>,
        &mut watch::Receiver<Option<Ends>>,
    ),
) -> bool {
    match out {
        Outbound::Binary(data) => {
            if !write_raced(sink.send(Message::Binary(data)), deadline, stop_rx).await {
                signal_stop(stop_tx, ends(Close::Normal, Close::Normal));
                return false;
            }
            true
        }
        Outbound::Finish(why) => {
            signal_stop(stop_tx, *why);
            false
        }
    }
}
