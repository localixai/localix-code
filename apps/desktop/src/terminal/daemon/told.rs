//! What localixd tells of a terminal besides its frames and its end: what its program says
//! (a title, the folder it is in, a bell, a note for the person, its status, a copy for the
//! clipboard, whether it reads a line it does not show), the shell's steps by its marks, and the
//! process in front of it, read from the system (`localixd/docs/terminals.md`, "What a program
//! says"). Each is read here from its notification into the words the client acts on; the words
//! are the program's and untrusted, shown as text and acted on never.

use std::path::PathBuf;

use serde::de::DeserializeOwned;
use serde_json::Value;

use super::wire::types::{
    TerminalStatus, TerminalsBellNotification, TerminalsClipboardNotification,
    TerminalsFolderNotification, TerminalsForegroundNotification, TerminalsNoticeNotification,
    TerminalsSecretNotification, TerminalsStatusNotification, TerminalsStepNotification,
    TerminalsTitleNotification,
};

pub(super) const TITLE: &str = "_ai.localix/terminals/title";
pub(super) const FOLDER: &str = "_ai.localix/terminals/folder";
pub(super) const BELL: &str = "_ai.localix/terminals/bell";
pub(super) const NOTICE: &str = "_ai.localix/terminals/notice";
pub(super) const STATUS: &str = "_ai.localix/terminals/status";
pub(super) const STEP: &str = "_ai.localix/terminals/step";
pub(super) const CLIPBOARD: &str = "_ai.localix/terminals/clipboard";
pub(super) const FOREGROUND: &str = "_ai.localix/terminals/foreground";
pub(super) const SECRET: &str = "_ai.localix/terminals/secret";

/// One thing told of a terminal.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Told {
    /// The program's title; empty when it has none.
    Title(String),
    /// The folder the program says it is in; none when it is not known.
    Folder(Option<PathBuf>),
    Bell,
    /// A note for the person: its words, and its title when it gave one.
    Notice {
        title: Option<String>,
        body: String,
    },
    /// Every status record the program reports now, its own first.
    Status(Vec<TerminalStatus>),
    Step(Step),
    /// A copy for the clipboard, sent to the view that has the keyboard.
    Clipboard(String),
    /// The process in front of the terminal.
    Foreground(Front),
    /// Whether the program reads a line it does not show (a password).
    Secret(bool),
}

/// A step of the shell, by its marks.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Step {
    /// Its prompt is ready for a line.
    Prompt,
    /// A command it was given starts.
    Started,
    /// That command ended, with its exit status when the shell said one.
    Ended(Option<i32>),
}

/// The process in front of a terminal: the shell at its prompt, the command it runs, a program
/// that holds the screen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Front {
    pub(crate) pid: u32,
    /// Its arguments; empty when the system would not say them.
    pub(crate) argv: Vec<String>,
    pub(crate) cwd: Option<PathBuf>,
}

/// The terminal a notification of `method` is about and what it tells, read from `params`; none
/// for a method that is no terminal's notification, an error for one that cannot be read (or
/// tells what this client does not know: a step of another name).
pub(super) fn read(method: &str, params: Value) -> Option<Result<(String, Told), String>> {
    let told = match method {
        TITLE => of(params, |n: TerminalsTitleNotification| {
            Ok((n.terminal_id, Told::Title(n.title)))
        }),
        FOLDER => of(params, |n: TerminalsFolderNotification| {
            Ok((n.terminal_id, Told::Folder(n.folder.map(PathBuf::from))))
        }),
        BELL => of(params, |n: TerminalsBellNotification| {
            Ok((n.terminal_id, Told::Bell))
        }),
        NOTICE => of(params, |n: TerminalsNoticeNotification| {
            let (title, body) = (n.title, n.body);
            Ok((n.terminal_id, Told::Notice { title, body }))
        }),
        STATUS => of(params, |n: TerminalsStatusNotification| {
            Ok((n.terminal_id, Told::Status(n.status)))
        }),
        STEP => of(params, |n: TerminalsStepNotification| {
            let exit = (n.exit.as_ref()).and_then(|exit| i32::try_from(exit.as_i64()?).ok());
            let step = match n.step.as_str() {
                "prompt" => Step::Prompt,
                "commandStarted" => Step::Started,
                "commandEnded" => Step::Ended(exit),
                other => return Err(format!("a step this client does not know: {other}")),
            };
            Ok((n.terminal_id, Told::Step(step)))
        }),
        CLIPBOARD => of(params, |n: TerminalsClipboardNotification| {
            Ok((n.terminal_id, Told::Clipboard(n.text)))
        }),
        FOREGROUND => of(params, |n: TerminalsForegroundNotification| {
            let pid = (n.foreground.pid.as_u64()).and_then(|pid| u32::try_from(pid).ok());
            let pid = pid.ok_or("a process in front with no pid")?;
            let (argv, cwd) = (n.foreground.argv, n.foreground.cwd.map(PathBuf::from));
            Ok((n.terminal_id, Told::Foreground(Front { pid, argv, cwd })))
        }),
        SECRET => of(params, |n: TerminalsSecretNotification| {
            Ok((n.terminal_id, Told::Secret(n.reading)))
        }),
        _ => return None,
    };
    Some(told)
}

/// `params` read as `T`, then made into what it tells by `made`.
fn of<T: DeserializeOwned>(
    params: Value,
    made: impl FnOnce(T) -> Result<(String, Told), String>,
) -> Result<(String, Told), String> {
    serde_json::from_value(params)
        .map_err(|why| why.to_string())
        .and_then(made)
}

#[cfg(test)]
#[path = "told_tests.rs"]
mod tests;
