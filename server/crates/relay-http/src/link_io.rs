//! Full-duplex reader/control and writer loops for a device's link (`link.rs`): splits the
//! WebSocket so outbound frames race against `phase`, `fate`, and `4409` with a bounded write
//! deadline while incoming `auth`, enrollment and control frames keep moving.

use crate::enroll::on_text;
use crate::fate::Watch;
use crate::link::{due, heard};
use crate::relay::{LinkCmd, Phase, Relay, Who};
use crate::socket::{Step, Ws, until, write_raced};
use futures_util::stream::{SplitSink, SplitStream};
use futures_util::{SinkExt as _, StreamExt as _};
use relay_domain::{Close, ConnId, Liveness, Moment};
use relay_wire::{open_frame, throttled_frame};
use std::time::Duration;
use tokio::sync::{mpsc, watch};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::error::Error;

/// How many outbound frames may queue for the link's writer half.
const OUT_QUEUE: usize = 64;

/// Outbound write action for a link's writer half.
enum Out {
    Send(Message),
    Flush,
}

/// What woke a link's reader/control half.
enum Event {
    Phase,
    Cmd(Option<LinkCmd>),
    Read(Option<Result<Message, Error>>),
    Due,
    Fate(Close),
    Stopped,
}

fn signal_stop(tx: &watch::Sender<Option<Close>>, why: Close) {
    tx.send_if_modified(|cur| {
        if cur.is_none() {
            *cur = Some(why);
            true
        } else {
            false
        }
    });
}

/// Runs split reader/control and writer halves concurrently, then reunites the WebSocket.
pub(crate) async fn run(
    relay: &Relay,
    ws: Ws,
    rx: &mut mpsc::Receiver<LinkCmd>,
    (who, conn): (&Who, ConnId),
    fate: &mut Watch,
) -> (Close, Option<Ws>) {
    let write = Duration::from_millis(relay.settings.liveness.silence.millis());
    let (sink, stream) = ws.split();
    let (tx_out, rx_out) = mpsc::channel(OUT_QUEUE);
    let (stop_tx, stop_rx) = watch::channel(None);
    let (stream, sink) = tokio::join!(
        read_loop(
            relay,
            stream,
            rx,
            (who, conn),
            fate,
            tx_out,
            (&stop_tx, stop_rx.clone())
        ),
        write_loop(sink, rx_out, write, (&stop_tx, stop_rx.clone())),
    );
    let why = (*stop_rx.borrow()).unwrap_or(Close::Normal);
    (why, sink.reunite(stream).ok())
}

/// Writes queued frames to `sink`, racing every write against `stop_rx` and `deadline`.
async fn write_loop(
    mut sink: SplitSink<Ws, Message>,
    mut rx_out: mpsc::Receiver<Out>,
    deadline: Duration,
    (stop_tx, mut stop_rx): (
        &watch::Sender<Option<Close>>,
        watch::Receiver<Option<Close>>,
    ),
) -> SplitSink<Ws, Message> {
    while stop_rx.borrow_and_update().is_none() {
        let Some(out) = next_out(&mut rx_out, &mut stop_rx).await else {
            break;
        };
        if !write_one(&mut sink, out, deadline, &mut stop_rx).await {
            signal_stop(stop_tx, Close::Normal);
            break;
        }
    }
    sink
}

async fn next_out(
    rx_out: &mut mpsc::Receiver<Out>,
    stop_rx: &mut watch::Receiver<Option<Close>>,
) -> Option<Out> {
    tokio::select! {
        biased;
        _ = stop_rx.changed() => None,
        out = rx_out.recv() => out,
    }
}

async fn write_one(
    sink: &mut SplitSink<Ws, Message>,
    out: Out,
    deadline: Duration,
    stop_rx: &mut watch::Receiver<Option<Close>>,
) -> bool {
    match out {
        Out::Send(msg) => write_raced(sink.send(msg), deadline, stop_rx).await,
        Out::Flush => write_raced(sink.flush(), deadline, stop_rx).await,
    }
}

/// Reads incoming frames, presence commands, liveness, phase and fate for the link.
async fn read_loop(
    relay: &Relay,
    mut stream: SplitStream<Ws>,
    rx: &mut mpsc::Receiver<LinkCmd>,
    (who, conn): (&Who, ConnId),
    fate: &mut Watch,
    tx_out: mpsc::Sender<Out>,
    (stop_tx, mut stop_rx): (
        &watch::Sender<Option<Close>>,
        watch::Receiver<Option<Close>>,
    ),
) -> SplitStream<Ws> {
    let mut live = Liveness::new(relay.settings.liveness, relay.ticks.now());
    let mut phase = relay.phase.subscribe();
    while stop_rx.borrow_and_update().is_none() {
        if *phase.borrow_and_update() != Phase::Serving {
            signal_stop(stop_tx, Close::Restarting);
            break;
        }
        let event = next(
            relay,
            &mut stream,
            rx,
            (&mut phase, fate, &mut stop_rx),
            live.next_due(),
        )
        .await;
        if !dispatch(relay, &mut live, (who, conn), event, (&tx_out, stop_tx)).await {
            break;
        }
    }
    stream
}

async fn dispatch(
    relay: &Relay,
    live: &mut Liveness,
    (who, conn): (&Who, ConnId),
    event: Event,
    (tx_out, stop_tx): (&mpsc::Sender<Out>, &watch::Sender<Option<Close>>),
) -> bool {
    let step = match event {
        Event::Stopped => return false,
        Event::Read(Some(Ok(Message::Text(text)))) => {
            live.heard(relay.ticks.now());
            on_text(relay, (who, conn), &text).await
        }
        other @ (Event::Phase | Event::Cmd(_) | Event::Read(_) | Event::Due | Event::Fate(_)) => {
            react(relay, live, other)
        }
    };
    apply_step(step, tx_out, stop_tx)
}

fn apply_step(
    step: Step,
    tx_out: &mpsc::Sender<Out>,
    stop_tx: &watch::Sender<Option<Close>>,
) -> bool {
    match step {
        Step::Nothing => true,
        Step::Send(msg) => {
            if tx_out.try_send(Out::Send(msg)).is_err() {
                signal_stop(stop_tx, Close::Normal);
                return false;
            }
            true
        }
        Step::Flush => {
            let _queued = tx_out.try_send(Out::Flush);
            true
        }
        Step::End(why) => {
            signal_stop(stop_tx, why);
            false
        }
    }
}

/// Waits for the next thing on the link.
async fn next(
    relay: &Relay,
    stream: &mut SplitStream<Ws>,
    rx: &mut mpsc::Receiver<LinkCmd>,
    (phase, fate, stop_rx): (
        &mut watch::Receiver<Phase>,
        &mut Watch,
        &mut watch::Receiver<Option<Close>>,
    ),
    due: Moment,
) -> Event {
    tokio::select! {
        biased;
        ctrl = next_ctrl(relay, phase, fate, stop_rx) => ctrl,
        cmd = rx.recv() => Event::Cmd(cmd),
        read = stream.next() => Event::Read(read),
        () = until(relay.ticks.as_ref(), due) => Event::Due,
    }
}

async fn next_ctrl(
    relay: &Relay,
    phase: &mut watch::Receiver<Phase>,
    fate: &mut Watch,
    stop_rx: &mut watch::Receiver<Option<Close>>,
) -> Event {
    tokio::select! {
        biased;
        _ = stop_rx.changed() => Event::Stopped,
        _ = phase.changed() => Event::Phase,
        why = fate.ended(relay) => Event::Fate(why),
    }
}

/// What the link does about `event`.
fn react(relay: &Relay, live: &mut Liveness, event: Event) -> Step {
    match event {
        Event::Phase | Event::Stopped => Step::Nothing,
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
