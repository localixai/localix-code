//! `localixd stop`: ends the `serve` of this folder as SIGTERM does (its harnesses stopped, the
//! store flushed, its clients closed; their bridging `acp` exit 0). Who holds the socket is read
//! from the pid its claim wrote (`daemon.pid`, 0600, S4), trusted only while that daemon answers
//! on the socket, so a pid the system gave to another process since is never signalled. The end
//! is an event: a connection opened before the signal closes when the daemon exits, waited for
//! with one deadline (E5). Nothing running is not an error. `acp` ends an older `serve` the same
//! way ([`end`], `crate::bridge::opening`), naming the pid it read before that `serve` answered
//! it, so a `serve` another `acp` started in its place since is never the one signalled.

use std::path::Path;
use std::process::ExitCode;
use std::time::Duration;

use futures::StreamExt as _;
use localixd_transport::{CLIENT_MESSAGE_BYTES, Holder, Socket};

use crate::boot::{self, BootError};

/// How long a `serve` may take to end: its harnesses' stop grace and its clients' flush, with room.
const STOP_WITHIN: Duration = Duration::from_secs(30);

/// Why a `serve` could not be stopped.
#[derive(Debug, thiserror::Error)]
pub enum StopError {
    /// The daemon's folder is unknown.
    #[error(transparent)]
    Boot(#[from] BootError),
    /// The socket or its pid file could not be read.
    #[error(transparent)]
    Transport(#[from] localixd_transport::TransportError),
    /// A `serve` answers, but no claim wrote its pid: nothing is signalled.
    #[error("a serve answers on {0} but its pid is unknown")]
    NoPid(String),
    /// The signal could not be sent.
    #[error("pid {pid}: {source}")]
    Signal {
        /// Whom it was for.
        pid: u32,
        /// What the system said.
        #[source]
        source: std::io::Error,
    },
    /// It did not end within [`STOP_WITHIN`].
    #[error("serve (pid {0}) did not end within {STOP_WITHIN:?}")]
    Late(u32),
    /// The runtime could not be built.
    #[error("the runtime: {0}")]
    Runtime(#[source] std::io::Error),
}

/// Runs `localixd stop`; its exit code.
pub fn run() -> ExitCode {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(StopError::Runtime);
    let outcome = runtime.and_then(|runtime| runtime.block_on(stop()));
    let (text, code) = match outcome {
        Ok(Some(pid)) => (format!("localixd stopped (pid {pid})\n"), ExitCode::SUCCESS),
        Ok(None) => ("localixd is not running\n".to_owned(), ExitCode::SUCCESS),
        Err(error) => (format!("localixd: {error}\n"), ExitCode::from(1)),
    };
    let said = if code == ExitCode::SUCCESS {
        std::io::Write::write_all(&mut std::io::stdout(), text.as_bytes())
    } else {
        std::io::Write::write_all(&mut std::io::stderr(), text.as_bytes())
    };
    drop(said);
    code
}

/// Stops the `serve` that holds the folder's socket; the pid it had, none when none ran.
async fn stop() -> Result<Option<u32>, StopError> {
    let env = <localixd_os::Native as localixd_os::Places>::environment();
    let home = boot::home(&env)?;
    let socket = home.join("daemon.sock");
    end(&socket, None).await
}

/// Ends the `serve` that answers on `socket` and waits for its end; the pid it had. None when
/// none answers, or, given `only`, when the one that answers is not that pid (another took its
/// place): nothing is signalled then.
///
/// # Errors
/// [`StopError`] when the one that answers wrote no pid, cannot be signalled or does not end
/// within [`STOP_WITHIN`].
pub async fn end(socket: &Path, only: Option<u32>) -> Result<Option<u32>, StopError> {
    let Some(Holder { pid }) = Socket::holder(socket).await? else {
        return Ok(None);
    };
    let pid = pid.ok_or_else(|| StopError::NoPid(socket.display().to_string()))?;
    if only.is_some_and(|only| only != pid) {
        return Ok(None);
    }
    // Opened before the signal: its end is the daemon's.
    let (_to_daemon, mut from_daemon) = Socket::connect(socket, CLIENT_MESSAGE_BYTES).await?;
    localixd_process::ask_to_end(pid).map_err(|source| StopError::Signal { pid, source })?;
    let ended = tokio::time::timeout(STOP_WITHIN, async {
        while let Some(Ok(_line)) = from_daemon.next().await {}
    });
    ended.await.map_err(|_late| StopError::Late(pid))?;
    Ok(Some(pid))
}
