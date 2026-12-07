//! The local endpoint on Windows: a named pipe, made with an access list only its owner is on and
//! closed to other machines, and reached only when the process serving it is the same user's
//! (`localixd_os::windows::pipe`, S1, S4). A pipe has no file, so the endpoint's path holds a
//! file of its own that names the pipe: what a gone daemon leaves, found, dialled and replaced as
//! a Unix socket's file is. The pipe's name is the path's (`pipe::name_for`), so one folder is
//! one pipe for every client, and two daemons of one user in two folders never meet.
//!
//! A pipe instance takes one client, so a task keeps one listening at all times and queues the
//! ones clients connected to until the daemon accepts them: the backlog a socket's `listen` has,
//! without which a client that is not accepted yet (a probe of a running daemon) leaves the next
//! one busy.

use std::fs::FileType;
use std::io;
use std::path::Path;
use std::pin::Pin;
use std::task::{Context, Poll};

use localixd_os::windows::pipe::{self, Way};
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};
use tokio::net::windows::named_pipe::{NamedPipeClient, NamedPipeServer};
use tokio::sync::{Mutex, mpsc};
use tokio::task::AbortHandle;

use super::Endpoint;

/// One connection to the daemon's pipe, from either end.
#[derive(Debug)]
pub enum Stream {
    /// One the daemon accepted.
    Accepted(NamedPipeServer),
    /// One this process dialled.
    Dialled(NamedPipeClient),
}

/// How many connected clients wait to be accepted before the next finds the pipe busy, as a
/// socket's backlog.
const BACKLOG: usize = 64;

/// What listens on the pipe: the connections waiting to be accepted, and the task that keeps an
/// instance listening, ended with the listener.
#[derive(Debug)]
pub(crate) struct Listener {
    waiting: Mutex<mpsc::Receiver<io::Result<NamedPipeServer>>>,
    keeper: AbortHandle,
}

impl Drop for Listener {
    fn drop(&mut self) {
        self.keeper.abort();
    }
}

/// Waits for a client on `next`, queues it, and listens again on a fresh instance; ends when the
/// listener is gone or no instance can be made (that failure is the next accept's).
async fn keep_listening(
    name: String,
    mut next: NamedPipeServer,
    waiting: mpsc::Sender<io::Result<NamedPipeServer>>,
) {
    loop {
        let connected = next.connect().await;
        let fresh = pipe::serve(&name, false, Way::Both);
        let (queued, again) = match (connected, fresh) {
            (Ok(()), Ok(fresh)) => (Ok(std::mem::replace(&mut next, fresh)), true),
            // A client gone before it was accepted: its instance is dropped, as a socket's
            // accept reports a connection reset.
            (Err(error), Ok(fresh)) => {
                next = fresh;
                (Err(error), true)
            }
            (_, Err(error)) => (Err(error), false),
        };
        if waiting.send(queued).await.is_err() || !again {
            return;
        }
    }
}

/// The Windows endpoint ([`Endpoint`]).
#[derive(Debug, Clone, Copy)]
pub(crate) struct Windows;

impl Endpoint for Windows {
    type Listener = Listener;
    type Stream = Stream;

    // What a path may be before the system's long-path setting matters, with room for the pid
    // file beside it.
    const MOST_PATH_BYTES: usize = 240;

    fn is_endpoint(path: &Path, kind: FileType) -> bool {
        // The file names its pipe and nothing else: a few dozen bytes, read whole.
        let name = pipe::name_for(path);
        kind.is_file() && std::fs::read(path).is_ok_and(|said| said.as_slice() == name.as_bytes())
    }

    fn bind(path: &Path) -> io::Result<Listener> {
        let name = pipe::name_for(path);
        // The first instance, so a name some process serves already is refused.
        let first = pipe::serve(&name, true, Way::Both)?;
        // In the daemon's own folder, whose access list its files take (S4).
        std::fs::write(path, &name)?;
        let (to, waiting) = mpsc::channel(BACKLOG);
        let keeper = tokio::spawn(keep_listening(name, first, to)).abort_handle();
        Ok(Listener {
            waiting: Mutex::new(waiting),
            keeper,
        })
    }

    async fn accept(listener: &Listener) -> io::Result<Stream> {
        match listener.waiting.lock().await.recv().await {
            Some(connected) => connected.map(Stream::Accepted),
            None => Err(io::Error::new(
                io::ErrorKind::BrokenPipe,
                "the pipe listens no more: no instance of it could be made",
            )),
        }
    }

    async fn dial(path: &Path) -> io::Result<Stream> {
        if !tokio::fs::try_exists(path).await? {
            return Err(io::Error::new(
                io::ErrorKind::NotFound,
                format!("no endpoint at {}", path.display()),
            ));
        }
        pipe::dial(&pipe::name_for(path)).await.map(Stream::Dialled)
    }
}

impl AsyncRead for Stream {
    fn poll_read(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        match self.get_mut() {
            Self::Accepted(pipe) => Pin::new(pipe).poll_read(cx, buf),
            Self::Dialled(pipe) => Pin::new(pipe).poll_read(cx, buf),
        }
    }
}

impl AsyncWrite for Stream {
    fn poll_write(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<io::Result<usize>> {
        match self.get_mut() {
            Self::Accepted(pipe) => Pin::new(pipe).poll_write(cx, buf),
            Self::Dialled(pipe) => Pin::new(pipe).poll_write(cx, buf),
        }
    }

    fn poll_flush(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        match self.get_mut() {
            Self::Accepted(pipe) => Pin::new(pipe).poll_flush(cx),
            Self::Dialled(pipe) => Pin::new(pipe).poll_flush(cx),
        }
    }

    fn poll_shutdown(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        match self.get_mut() {
            Self::Accepted(pipe) => Pin::new(pipe).poll_shutdown(cx),
            Self::Dialled(pipe) => Pin::new(pipe).poll_shutdown(cx),
        }
    }
}
