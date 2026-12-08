//! [`Pty`] on Windows: the program runs in a pseudo console (`localixd_os::windows::console`),
//! started suspended, put in a job of its own and then let run, so it is stopped with all it
//! started (S3); its argv is literal, found on the `PATH` of the environment it is given, and
//! that environment is all it gets. The console's two pipes are read and written as the runtime
//! says they are ready, no thread of the daemon's. No helper runs between the daemon and the
//! program: [`Pty::exec`] is not used here.
//!
//! The process in front is best effort (`front.rs`): Windows says which process a console's
//! keyboard goes to only to processes attached to it, so it is read as the newest of the
//! program's descendants, the program itself when it has none, and is none when the table cannot
//! be read.

use std::ffi::OsString;
use std::io;

use localixd_os::windows::command;
use localixd_os::windows::console::Console;
use localixd_os::windows::job::Job;
use localixd_os::windows::process::Process;
use tokio::sync::mpsc;

use crate::error::ProcessError;
use crate::os::Pty;
use crate::program::Exit;
use crate::pty::{Control, Opening, Sink};

mod front;
mod run;
mod title;

/// A started terminal: its console, its program and the program's job, which ends them all when
/// dropped.
#[derive(Debug)]
pub(crate) struct Terminal {
    console: Console,
    process: Process,
    job: Job,
    program: String,
    /// The console's own title, taken out of its output (`title.rs`).
    title: title::ConsoleTitle,
}

impl Pty for Terminal {
    fn open(opening: &Opening) -> impl Future<Output = Result<Self, ProcessError>> + Send {
        open(opening)
    }

    fn id(&self) -> Option<u32> {
        Some(self.process.id())
    }

    fn run<S: Sink + Send>(
        self,
        control: mpsc::Receiver<Control>,
        sink: S,
    ) -> impl Future<Output = Result<Exit, ProcessError>> + Send {
        self.run_until_gone(control, sink)
    }

    fn exec(_args: Vec<OsString>) -> io::Error {
        io::Error::new(
            io::ErrorKind::Unsupported,
            "a terminal's program is started by the daemon itself on Windows",
        )
    }
}

/// Opens a console of `opening.size` and starts its program in it.
async fn open(opening: &Opening) -> Result<Terminal, ProcessError> {
    let program = opening.argv.first().cloned().unwrap_or_default();
    let start = |source: io::Error| ProcessError::Start {
        program: program.clone(),
        source,
    };
    if opening.argv.is_empty() {
        return Err(start(io::Error::new(
            io::ErrorKind::InvalidInput,
            "an empty argv",
        )));
    }
    let launch = command::resolve(&opening.argv, &opening.env)
        .ok_or_else(|| start(io::Error::new(io::ErrorKind::NotFound, "no such program")))?;
    let made = |source: io::Error| ProcessError::Terminal {
        program: program.clone(),
        source,
    };
    let console = Console::open(opening.size.cols, opening.size.rows)
        .await
        .map_err(made)?;
    let job = Job::new().map_err(made)?;
    let process = console
        .start(&launch, &opening.env, &opening.cwd, &job)
        .map_err(start)?;
    let title = title::ConsoleTitle::new(&launch.program);
    Ok(Terminal {
        console,
        process,
        job,
        program,
        title,
    })
}
