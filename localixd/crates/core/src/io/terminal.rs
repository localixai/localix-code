//! A terminal's pseudo-terminal as the core asks the shell to drive it
//! ([`Effect::Terminal`](crate::Effect::Terminal)) and hears back from it
//! ([`Input::Terminal`](crate::Input::Terminal)): opened from literal argv with its whole
//! environment (S3), typed into, resized, closed; its output and its end. The bytes are carried
//! as [`Bytes`], whose `Debug` says only how many, so a terminal's content never reaches a log
//! (S7).

use std::collections::BTreeMap;

use localixd_contracts::ids::TerminalId;

use crate::input::Ended;

/// Bytes a terminal wrote or is typed; `Debug` gives their count alone (S7).
#[derive(Clone, PartialEq, Eq, Default)]
pub struct Bytes(Vec<u8>);

impl Bytes {
    /// The bytes, carried.
    #[must_use]
    pub const fn new(bytes: Vec<u8>) -> Self {
        Self(bytes)
    }

    /// The bytes.
    #[must_use]
    pub fn as_slice(&self) -> &[u8] {
        &self.0
    }

    /// The bytes, taken.
    #[must_use]
    pub fn into_vec(self) -> Vec<u8> {
        self.0
    }
}

impl std::fmt::Debug for Bytes {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Bytes({})", self.0.len())
    }
}

/// A terminal's size in cells, as the PTY takes it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TerminalSize {
    /// Its width.
    pub cols: u16,
    /// Its height.
    pub rows: u16,
}

/// A terminal to open: its program's literal argv, its folder by its real path and its whole
/// environment.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TerminalOpen {
    /// The terminal.
    pub id: TerminalId,
    /// Its argv, the program first.
    pub argv: Vec<String>,
    /// Its folder, a real path (S2).
    pub cwd: String,
    /// Its whole environment.
    pub env: BTreeMap<String, String>,
    /// Its size.
    pub size: TerminalSize,
}

/// What the shell does to a terminal's PTY.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TerminalCall {
    /// Opens it; its output and end come back as [`TerminalEvent`]s.
    Open(Box<TerminalOpen>),
    /// Writes bytes to it, in order.
    Input(TerminalId, Bytes),
    /// Gives it a new size.
    Resize(TerminalId, TerminalSize),
    /// Ends its program's process group (SIGHUP, SIGKILL after the grace); its end follows.
    Close(TerminalId),
}

/// What the shell hears from a terminal's PTY.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TerminalEvent {
    /// Bytes it wrote.
    Output(Bytes),
    /// Its program ended, every byte it wrote told before.
    Exited(Ended),
    /// It could not be opened; what the system said, for the log and the person.
    Failed(String),
    /// Another process came to its front (the group its terminal gives the keyboard to), as the
    /// system says it.
    Foreground(Foreground),
}

/// The process in front of a terminal, as the system says it: the leader of its foreground group.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Foreground {
    /// Its process id, its group's.
    pub pid: u32,
    /// Its arguments, the program first; empty when the system would not say them.
    pub argv: Vec<String>,
    /// The folder it works in, when the system says it.
    pub cwd: Option<String>,
}
