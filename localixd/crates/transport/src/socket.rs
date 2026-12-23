//! The daemon's local socket: its folder private, an endpoint left by a daemon that is gone
//! removed, the endpoint its owner's alone so holding it is being the device `local`, and every
//! connection's request read and upgraded by `served` (`/acp`, ACP over WebSocket). A claim is
//! one step under the lock of the pid file beside it (`holder`), which names who holds it. What
//! the endpoint is on one system is `crate::os`'s (R6: a Unix socket file on Unix).

use std::io;
use std::path::{Path, PathBuf};

use futures::{SinkExt as _, StreamExt as _, future};
use localixd_os::PrivateFiles as _;
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::{self, Message};

use crate::TransportError;
use crate::lines::Lines;
use crate::os::{Endpoint, LocalStream, Native};

mod holder;

/// The longest socket path the system takes.
const MOST_PATH_BYTES: usize = Native::MOST_PATH_BYTES;

/// The daemon that holds a socket.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Holder {
    /// Its process id, as its claim wrote it; none when the file holds no number.
    pub pid: Option<u32>,
}

/// The daemon's socket, removed when dropped.
#[derive(Debug)]
pub struct Socket {
    listener: <Native as Endpoint>::Listener,
    path: PathBuf,
}

impl Socket {
    /// Whether a socket may be made at `path`: the kernel takes paths this long.
    #[must_use]
    pub fn fits(path: &Path) -> bool {
        path.as_os_str().len() <= MOST_PATH_BYTES
    }

    /// Binds `path`: its folder made private (0700 on Unix), a stale socket removed, the socket its
    /// owner's alone (0600), this
    /// process's pid in the file beside it; all under that file's lock, so of two claims at once
    /// one binds and the other finds it running.
    ///
    /// # Errors
    /// [`TransportError`] when the path is too long, something else is there, another daemon
    /// answers on it ([`TransportError::Running`], with its pid), or the system refuses.
    pub async fn claim(path: &Path) -> Result<Self, TransportError> {
        let failed = |source| TransportError::Io {
            path: path.to_owned(),
            source,
        };
        if !Self::fits(path) {
            return Err(TransportError::PathTooLong {
                path: path.to_owned(),
                most: MOST_PATH_BYTES,
            });
        }
        if let Some(folder) = path.parent() {
            let folder = folder.to_owned();
            tokio::task::spawn_blocking(move || localixd_os::Native::own_folder(&folder))
                .await
                .map_err(io::Error::other)
                .and_then(|made| made)
                .map_err(failed)?;
        }
        let held = holder::Held::take(path)
            .await
            .map_err(|source| TransportError::Io {
                path: holder::pid_path(path),
                source,
            })?;
        match tokio::fs::symlink_metadata(path).await {
            Ok(found) if !Native::is_endpoint(path, found.file_type()) => {
                return Err(TransportError::NotASocket(path.to_owned()));
            }
            Ok(_) => {
                if Native::dial(path).await.is_ok() {
                    let pid = held.pid().await;
                    return Err(TransportError::Running {
                        path: path.to_owned(),
                        pid,
                    });
                }
                tokio::fs::remove_file(path).await.map_err(failed)?;
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(failed(error)),
        }
        let listener = Native::bind(path).map_err(failed)?;
        held.write_own()
            .await
            .map_err(|source| TransportError::Io {
                path: holder::pid_path(path),
                source,
            })?;
        Ok(Self {
            listener,
            path: path.to_owned(),
        })
    }

    /// Who holds the socket at `path`: `Some` with the pid its claim wrote when a daemon answers
    /// on it, `None` when none does. Read under the claim's lock, so never mid-claim.
    ///
    /// # Errors
    /// [`TransportError::Io`] when the pid file cannot be opened or locked.
    pub async fn holder(path: &Path) -> Result<Option<Holder>, TransportError> {
        let held = holder::Held::existing(path)
            .await
            .map_err(|source| TransportError::Io {
                path: holder::pid_path(path),
                source,
            })?;
        let Some(held) = held else {
            return Ok(None);
        };
        if Native::dial(path).await.is_err() {
            return Ok(None);
        }
        Ok(Some(Holder {
            pid: held.pid().await,
        }))
    }

    /// The pid the last claim of the socket at `path` wrote, read under the claim's lock and
    /// without dialing it: for a client already connected, whose own connection says a daemon
    /// answers, and which must not open a second one. None when no claim wrote a number.
    ///
    /// # Errors
    /// [`TransportError::Io`] when the pid file cannot be opened or locked.
    pub async fn claimed_pid(path: &Path) -> Result<Option<u32>, TransportError> {
        let held = holder::Held::existing(path)
            .await
            .map_err(|source| TransportError::Io {
                path: holder::pid_path(path),
                source,
            })?;
        match held {
            Some(held) => Ok(held.pid().await),
            None => Ok(None),
        }
    }

    /// Where it listens.
    #[must_use]
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// The next connection, its request not read yet (`served::read_request`), so one slow
    /// handshake never holds the next accept.
    ///
    /// # Errors
    /// What the system said of the accept.
    pub async fn accept(&self) -> io::Result<LocalStream> {
        Native::accept(&self.listener).await
    }

    /// A connection to whoever listens on `path`, nothing said on it yet: what a client speaks
    /// HTTP or a WebSocket over itself, the same on every system.
    ///
    /// # Errors
    /// What the system said (nothing listens there).
    pub async fn dial(path: &Path) -> io::Result<LocalStream> {
        Native::dial(path).await
    }

    /// Connects to the daemon listening on `path` as a client (`localixd acp` through a running
    /// `serve`, and tests), its text frames each at most `most` bytes.
    ///
    /// # Errors
    /// [`TransportError::Io`] when nothing listens; [`TransportError::Upgrade`] when the
    /// handshake fails.
    pub async fn connect(path: &Path, most: usize) -> Result<Lines, TransportError> {
        Self::connect_to(path, "ws://localhost/acp", most).await
    }

    /// Connects to the daemon listening on `path` at `url`, as [`Socket::connect`] does: the
    /// address may ask for a narrower device than `local` (`ws://localhost/acp?device=browser`).
    ///
    /// # Errors
    /// [`TransportError::Io`] when nothing listens; [`TransportError::Upgrade`] when the
    /// handshake fails or the daemon refuses the device.
    pub async fn connect_to(path: &Path, url: &str, most: usize) -> Result<Lines, TransportError> {
        let stream = Native::dial(path)
            .await
            .map_err(|source| TransportError::Io {
                path: path.to_owned(),
                source,
            })?;
        let config = WebSocketConfig::default()
            .max_message_size(Some(most))
            .max_frame_size(Some(most));
        let (socket, _answer) =
            tokio_tungstenite::client_async_with_config(url, stream, Some(config))
                .await
                .map_err(TransportError::Upgrade)?;
        Ok(client_lines(socket))
    }
}

/// A client's WebSocket text frames as lines. The daemon's close frame is the end of what comes:
/// a daemon that ends on purpose closes its connections so, and its process may be gone before
/// the answer to its close could be written. A connection that ends without one (the daemon
/// killed) is an error.
fn client_lines(socket: tokio_tungstenite::WebSocketStream<LocalStream>) -> Lines {
    let (sink, stream) = socket.split();
    let outgoing = sink
        .with(|line: String| future::ready(Ok::<_, tungstenite::Error>(Message::text(line))))
        .sink_map_err(ws_error);
    let incoming = stream
        .take_while(|message| future::ready(!matches!(message, Ok(Message::Close(_)))))
        .filter_map(|message| future::ready(line_of(message)));
    (Box::pin(outgoing), Box::pin(incoming))
}

impl Drop for Socket {
    fn drop(&mut self) {
        // The next daemon removes a socket left behind as well, so a failure here only leaves a
        // file that `claim` takes care of.
        drop(std::fs::remove_file(&self.path));
    }
}

/// A frame as a line: text is one, control frames are none, anything else ends the connection.
pub(crate) fn line_of(message: Result<Message, tungstenite::Error>) -> Option<io::Result<String>> {
    match message {
        Ok(Message::Text(text)) => Some(Ok(text.as_str().to_owned())),
        Ok(Message::Binary(_)) => Some(Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "a binary frame on the socket: ACP is text",
        ))),
        Ok(Message::Ping(_) | Message::Pong(_) | Message::Close(_) | Message::Frame(_)) => None,
        Err(error) => Some(Err(ws_error(error))),
    }
}

/// A WebSocket error as the line streams say errors: the system's own when it is one.
pub(crate) fn ws_error(error: tungstenite::Error) -> io::Error {
    if let tungstenite::Error::Io(error) = error {
        error
    } else {
        io::Error::other(error)
    }
}
