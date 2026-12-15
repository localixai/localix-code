//! What a terminal's program tells its terminal beyond the screen, sent to the connections that
//! view it (`_ai.localix/terminals/*` notifications): its title, the folder its shell is in, the
//! bell, a copy for the person's clipboard, a note for the person, what it says it is doing (the
//! program status protocol), the steps of a command its shell reports, and the process in front. The words are the
//! program's and untrusted: plain text on one line, bounded by the daemon, for a client to show
//! as text and never act on. Every kind a client reads is open (D3): a newer daemon may add one.

use serde::{Deserialize, Serialize};

use crate::ids::TerminalId;
use crate::wire::{Count, Open, SafeInt, Variant, Whole, present};

/// A percentage of work done, 0 to 100.
pub type Progress = Whole<0, 100>;

/// `_ai.localix/terminals/title`: the program set the terminal's title (OSC 0, 2).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalTitle {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// Its title now; empty when the program cleared it.
    pub title: String,
}

/// `_ai.localix/terminals/folder`: the shell said the folder it is in (OSC 7).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalFolder {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// The folder, an absolute path; absent when the shell cleared it.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub folder: Option<String>,
}

/// Params that name only a terminal: `_ai.localix/terminals/bell`, the program rang the bell.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalBell {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
}

/// `_ai.localix/terminals/clipboard`: the program asked for text on the person's clipboard
/// (OSC 52). Sent only to the connection whose view of the terminal has the keyboard.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalClipboard {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// The text, at most a mebibyte.
    pub text: String,
}

/// `_ai.localix/terminals/notice`: the program asked the person be told something (OSC 9, 777).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalNotice {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// Its title; absent when the program gave none.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub title: Option<String>,
    /// What it says.
    pub body: String,
}

/// What a program says it is doing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TerminalStatusState {
    /// At rest, waiting for the person's next instruction.
    Idle,
    /// Working on its own.
    Working,
    /// It finished a piece of work, for the person to look at.
    Done,
    /// It cannot go on until the person does something.
    Blocked,
    /// It failed and stopped.
    Error,
}

impl Variant for TerminalStatusState {}

/// What a blocked program needs of the person.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TerminalStatusNeeds {
    /// A yes to do something.
    Permission,
    /// An answer to type.
    Question,
    /// A sign-in, a password, a token.
    Auth,
}

impl Variant for TerminalStatusNeeds {}

/// One record of what a terminal's program says it is doing (OSC 7501): the program itself, or
/// a part of its work.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalStatus {
    /// The part of its work it is about (`a`, its part `a/b`); absent for the program itself.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub id: Option<String>,
    /// What it is doing.
    pub state: Open<TerminalStatusState>,
    /// What it needs of the person, while blocked.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub needs: Option<Open<TerminalStatusNeeds>>,
    /// How far along it is; absent when it gave no number.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub progress: Option<Progress>,
    /// The program's stable name for machines (`cargo`), its own or its nearest parent's.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub app: Option<String>,
    /// A short label for people.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub title: Option<String>,
    /// One line for people of what it does or waits for.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub message: Option<String>,
}

/// `_ai.localix/terminals/status`: what the program says it is doing changed; every record now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalStatuses {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// Every record, the program's own first; empty when none is left.
    pub status: Vec<TerminalStatus>,
}

/// A step of a command its shell reports (OSC 133).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TerminalStepKind {
    /// The shell shows its prompt: it waits for a command.
    Prompt,
    /// A command typed at the prompt started.
    CommandStarted,
    /// That command ended.
    CommandEnded,
}

impl Variant for TerminalStepKind {}

/// `_ai.localix/terminals/step`: the shell reported a step of a command.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalStep {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// The step.
    pub step: Open<TerminalStepKind>,
    /// The command's exit code, on `commandEnded` when the shell said it.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub exit: Option<SafeInt>,
    /// How long the command ran, in milliseconds, on `commandEnded`.
    #[serde(
        rename = "ranMs",
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub ran_ms: Option<Count>,
}

/// The process in front of a terminal: the leader of the group its terminal gives the keyboard to
/// (the shell at its prompt, the command it runs, a full-screen program). Read by the daemon from
/// the system, never from the program's output; bounded: at most [`FOREGROUND_ARGS`] arguments of
/// at most [`FOREGROUND_ARG`] bytes each, what is not text made text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalForeground {
    /// Its process id, its group's.
    pub pid: Count,
    /// Its arguments, the program first; empty when the system would not say them.
    pub argv: Vec<String>,
    /// The folder it works in; absent when the system would not say it.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub cwd: Option<String>,
}

/// The most arguments [`TerminalForeground::argv`] holds.
pub const FOREGROUND_ARGS: usize = 64;
/// The most bytes of one argument in [`TerminalForeground::argv`].
pub const FOREGROUND_ARG: usize = 1024;

/// `_ai.localix/terminals/foreground`: another process came to the front of the terminal.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalForegroundChanged {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// The process in front now.
    pub foreground: TerminalForeground,
}

crate::wire::objects!(
    TerminalForeground,
    TerminalForegroundChanged,
    TerminalTitle,
    TerminalFolder,
    TerminalBell,
    TerminalClipboard,
    TerminalNotice,
    TerminalStatus,
    TerminalStatuses,
    TerminalStep,
);
