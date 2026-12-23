//! `localixd acp` as the way in: a process whose standard streams are the connection. It joins the
//! daemon that runs already, or starts it.

use std::process::Stdio;
use std::time::Duration;

use tokio::io::{AsyncRead, AsyncReadExt as _};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::task::JoinHandle;

use crate::connection::Connection;
use crate::failed::ConnectError;
use crate::find;
use crate::protocol::types::{ClientCapabilities, Implementation};

/// How much of the end of what the program complained of is kept.
const COMPLAINT: usize = 8 * 1024;
/// How long a program whose streams are closed may take to end.
const ENDING: Duration = Duration::from_secs(5);

/// A connection by way of `localixd acp`. Dropped, it ends the program; the daemon goes on.
#[derive(Debug)]
pub struct Localixd {
    /// The connection.
    pub connection: Connection<ChildStdout, ChildStdin>,
    child: Child,
    complaint: JoinHandle<Vec<u8>>,
}

/// The program that opens a connection, found as [`find::program`] finds it, with the PATH of the
/// person's login shell: an application opened from the desktop has only the system's, and the
/// agents need theirs.
///
/// # Errors
///
/// When localixd is not installed.
pub async fn command() -> Result<Command, find::Missing> {
    // The shell may take seconds to say its PATH.
    let found = tokio::task::spawn_blocking(|| {
        let path = find::login_path();
        find::program(path.as_deref()).map(|program| (program, path))
    });
    let (program, path) = found.await.ok().flatten().ok_or(find::Missing)?;
    let mut command = Command::new(program);
    command.arg("acp").kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    if let Some(path) = path {
        command.env("PATH", path);
    }
    Ok(command)
}

impl Localixd {
    /// Runs `command` ([`command()`] gives one) and greets it.
    ///
    /// # Errors
    ///
    /// When it cannot be run, ends, or is not one this SDK can go on with.
    pub async fn start(
        mut command: Command,
        client: Implementation,
        can: ClientCapabilities,
    ) -> Result<Self, ConnectError> {
        command.stdin(Stdio::piped()).stdout(Stdio::piped());
        command.stderr(Stdio::piped()).kill_on_drop(true);
        let not_run = |why| ConnectError::NotStarted(format!("localixd cannot be run: {why}"));
        let mut child = command.spawn().map_err(|e| not_run(e.to_string()))?;
        let streams = (child.stdin.take(), child.stdout.take(), child.stderr.take());
        let (Some(input), Some(output), Some(errors)) = streams else {
            return Err(not_run("it has no streams".to_owned()));
        };
        let complaint = tokio::spawn(end_of(errors));
        match Connection::over(output, input, client, can).await {
            Ok(connection) => Ok(Self {
                connection,
                child,
                complaint,
            }),
            Err(ConnectError::Failed(crate::Failed::Closed)) => {
                Err(ConnectError::NotStarted(ended(child, complaint).await))
            }
            Err(why) => Err(why),
        }
    }

    /// Ends the connection, and says what the program complained of last: once the connection is over
    /// by itself, why.
    pub async fn ended(self) -> String {
        drop(self.connection);
        ended(self.child, self.complaint).await
    }
}

/// What a program that ends complained of last. Its streams are closed, so it has nothing to wait
/// for; one that goes on all the same is ended.
async fn ended(mut child: Child, complaint: JoinHandle<Vec<u8>>) -> String {
    let said = tokio::time::timeout(ENDING, complaint).await;
    // One that ended already is not there to be ended.
    let _ = child.start_kill();
    let said = said.ok().and_then(Result::ok).unwrap_or_default();
    let said = String::from_utf8_lossy(&said);
    let last = said.lines().rev().find(|line| !line.trim().is_empty());
    last.unwrap_or("localixd ended").trim().to_owned()
}

/// The end of what a stream says, read to its own.
async fn end_of(mut from: impl AsyncRead + Unpin) -> Vec<u8> {
    let (mut kept, mut piece) = (Vec::new(), [0; 1024]);
    while let Ok(read @ 1..) = from.read(&mut piece).await {
        kept.extend(piece.iter().take(read));
        let over = kept.len().saturating_sub(COMPLAINT);
        kept.drain(..over);
    }
    kept
}
