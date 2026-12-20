//! The shell's side of a served stream's `acp` channel: the connection's sink and stream as the
//! shell takes a client's lines, and the waits the carrier makes on them.

use std::io;

use futures::{Sink, Stream};
use localixd_channels::Delivered;
use tokio::sync::mpsc;

/// A message's body, of what a channel delivered.
pub(super) fn message_body(delivered: Delivered) -> Option<Vec<u8>> {
    match delivered {
        Delivered::Message { body, .. } => Some(body),
        Delivered::Opened { .. }
        | Delivered::Accepted { .. }
        | Delivered::Closed { .. }
        | Delivered::Bytes { .. }
        | Delivered::Ended { .. }
        | Delivered::GoAway
        | Delivered::Pong(_) => None,
    }
}

/// Room in the core's input; pending while there is no input (none yet, or the device ended it).
pub(super) async fn reserve(
    to_core: Option<&mpsc::Sender<io::Result<String>>>,
) -> Option<mpsc::OwnedPermit<io::Result<String>>> {
    match to_core {
        Some(to_core) => to_core.clone().reserve_owned().await.ok(),
        None => std::future::pending().await,
    }
}

/// The core's next answer; pending while there is no connection.
pub(super) async fn recv(from_core: Option<&mut mpsc::Receiver<String>>) -> Option<String> {
    match from_core {
        Some(from_core) => from_core.recv().await,
        None => std::future::pending().await,
    }
}

/// The core's side of the outgoing way: each message the connection writes.
pub(super) fn sink(to_device: mpsc::Sender<String>) -> impl Sink<String, Error = io::Error> + Send {
    futures::sink::unfold(to_device, |to_device, line: String| async move {
        to_device
            .send(line)
            .await
            .map_err(|_gone| io::Error::new(io::ErrorKind::BrokenPipe, "the stream closed"))?;
        Ok::<_, io::Error>(to_device)
    })
}

/// The core's side of the incoming way: each message, ending when the device ends the channel.
pub(super) fn stream(
    mut from_device: mpsc::Receiver<io::Result<String>>,
) -> impl Stream<Item = io::Result<String>> + Send {
    futures::stream::poll_fn(move |context| from_device.poll_recv(context))
}
