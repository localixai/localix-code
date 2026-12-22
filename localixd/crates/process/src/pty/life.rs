//! What a terminal's life is made of on every system: the owner's words read until its channel
//! closes, output and the process in front handed on until the sink takes no more, typing kept
//! within its bound, and the wait for a due moment. Each system's own loop
//! (`os/<system>/pty/run.rs`) reads, writes and stops its terminal around these.

use tokio::sync::mpsc;
use tokio::time::Instant;

use super::front::Foreground;
use super::{CHUNK, Control, Sink};

/// The most typed bytes kept for a program that does not read them (S6); what comes past it is
/// dropped, as a terminal whose program reads nothing loses what is typed.
const PENDING: usize = 1024 * 1024;

// Typing kept may be a whole chunk's worth.
const _: () = assert!(PENDING >= CHUNK);

/// The owner's next word; none, and the channel is let go, once it closed.
pub(crate) async fn recv(control: &mut Option<mpsc::Receiver<Control>>) -> Option<Control> {
    let channel = control.as_mut()?;
    let message = channel.recv().await;
    if message.is_none() {
        *control = None;
    }
    message
}

/// Hands `chunk` on while the sink takes output; whether it still does (once it said no, what
/// is read is dropped until the end).
pub(crate) async fn hand_on(sink: &mut Option<impl Sink>, chunk: &[u8]) -> bool {
    let Some(taking) = sink else {
        return true;
    };
    if taking.output(chunk.to_vec()).await {
        return true;
    }
    *sink = None;
    false
}

/// Tells the sink the process in front is `now` when it is another than `told`, the one last
/// told, which it becomes. Whether the sink still takes what it is told.
pub(crate) async fn told_front(
    sink: &mut Option<impl Sink>,
    told: &mut Option<Foreground>,
    now: Foreground,
) -> bool {
    if told.as_ref() == Some(&now) {
        return true;
    }
    *told = Some(now.clone());
    let Some(taking) = sink else {
        return true;
    };
    if taking.foreground(now).await {
        return true;
    }
    *sink = None;
    false
}

/// Keeps what is typed until it is written, as far as [`PENDING`] has room for it.
pub(crate) fn keep_typed(pending: &mut Vec<u8>, bytes: &[u8]) {
    let room = PENDING.saturating_sub(pending.len());
    pending.extend(bytes.iter().take(room));
}

/// Waits for the one due moment; never called without one (its branch is off then).
pub(crate) async fn sleep_until(deadline: Option<Instant>) {
    match deadline {
        Some(at) => tokio::time::sleep_until(at).await,
        None => std::future::pending().await,
    }
}
