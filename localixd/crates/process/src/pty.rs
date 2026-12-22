//! A program in a pseudo-terminal of its own (LXD-032's terminals): what it prints is read as it
//! comes, what is typed is written, its size is told, and it is stopped with its whole tree (S3).
//! How a terminal is made is the system's (`os::Pty`); what it promises is here, the same on
//! every system: no thread per terminal, no timer but one deadline a stop and one look at the
//! process in front once its output settles (E5). What a program prints is handed on in chunks
//! of at most [`CHUNK`] bytes, and handing it on is the backpressure: a reader that waits leaves
//! the program blocked on its next write (S6). Nothing here logs what crosses (S7).

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::future::Future;
use std::io;
use std::path::PathBuf;

use tokio::sync::mpsc;

use crate::error::ProcessError;
use crate::os::{self, Pty as _};
use crate::program::Exit;

pub(crate) mod front;
pub(crate) mod life;

pub use front::{ARGS, Foreground, Typing};

/// The most bytes handed on at once: what a ready end gives is gathered up to this.
pub const CHUNK: usize = 64 * 1024;

/// How long after a read of output the process in front is read.
pub const SETTLE: std::time::Duration = std::time::Duration::from_millis(100);

/// The hidden command of the daemon's binary that becomes the program in a terminal ([`exec`]).
pub const EXEC_COMMAND: &str = "__pty-exec";

/// A terminal's size, in character cells, and a cell's in pixels where it is known.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Size {
    /// Columns.
    pub cols: u16,
    /// Rows.
    pub rows: u16,
    /// A cell's width in pixels; 0, unknown.
    pub cell_width: u16,
    /// A cell's height in pixels; 0, unknown.
    pub cell_height: u16,
}

impl Size {
    /// `cols` by `rows` cells, their pixels unknown.
    #[must_use]
    pub const fn cells(cols: u16, rows: u16) -> Self {
        Self {
            cols,
            rows,
            cell_width: 0,
            cell_height: 0,
        }
    }

    /// The terminal's width and height in pixels, as a terminal tells its program (the cells
    /// times the cell, at most what the system's numbers hold); 0 each where the cell is unknown.
    #[must_use]
    pub const fn pixels(self) -> (u16, u16) {
        (
            self.cols.saturating_mul(self.cell_width),
            self.rows.saturating_mul(self.cell_height),
        )
    }
}

/// What a terminal starts.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Opening {
    /// The daemon's own binary, re-run as `<helper> __pty-exec -- <argv...>` where the system
    /// needs a step between the daemon and the program.
    pub helper: PathBuf,
    /// The program's literal argv, the program first (S3).
    pub argv: Vec<String>,
    /// The folder it starts in.
    pub cwd: PathBuf,
    /// Its whole environment: nothing of the daemon's own is passed beside it.
    pub env: BTreeMap<String, String>,
    /// Its size at the start.
    pub size: Size,
}

/// What the terminal's owner tells a running terminal.
#[derive(Debug)]
pub enum Control {
    /// Bytes typed, written to the program as its terminal takes them.
    Input(Vec<u8>),
    /// A new size; the program is told by the system.
    Resize(Size),
    /// The program and its tree are stopped: hung up on, then ended after the grace.
    Close,
}

/// Where a terminal's output goes.
pub trait Sink {
    /// Hands on one chunk; waiting here holds the program's output back. `false`: nobody takes
    /// output any more, and the terminal is closed.
    fn output(&mut self, bytes: Vec<u8>) -> impl Future<Output = bool> + Send;

    /// Another process came to the terminal's front; a sink that does not care takes it and
    /// drops it. `false`, as for output: nobody takes it any more, and the terminal is closed.
    fn foreground(&mut self, front: Foreground) -> impl Future<Output = bool> + Send {
        drop(front);
        std::future::ready(true)
    }
}

/// A started terminal: the system's, its program's whole tree killed when dropped.
#[derive(Debug)]
pub struct Terminal(os::Terminal);

impl Terminal {
    /// The program's process id, for the log.
    #[must_use]
    pub fn id(&self) -> Option<u32> {
        self.0.id()
    }

    /// Runs until the program's tree is gone and its output read: returns how the leader ended.
    /// `control` closed, or the sink saying nobody takes output, stops it as [`Control::Close`].
    ///
    /// # Errors
    /// [`ProcessError::Wait`] when waiting for the program fails; its tree is killed then.
    pub async fn run(
        self,
        control: mpsc::Receiver<Control>,
        sink: impl Sink + Send,
    ) -> Result<Exit, ProcessError> {
        self.0.run(control, sink).await
    }
}

/// Opens a terminal of `opening.size` and starts its program in it.
///
/// # Errors
/// [`ProcessError::Terminal`] when no terminal could be made, [`ProcessError::Start`] when the
/// program does not start (an empty argv among it), [`ProcessError::NoId`] when it has no id.
pub async fn open(opening: &Opening) -> Result<Terminal, ProcessError> {
    os::Terminal::open(opening).await.map(Terminal)
}

/// The body of `localixd __pty-exec -- <argv>`, the hidden command a terminal starts where the
/// system needs one between the daemon and the program ([`EXEC_COMMAND`]). It returns only when
/// it fails, with the error to print.
#[must_use]
pub fn exec(args: Vec<OsString>) -> io::Error {
    os::Terminal::exec(args)
}
