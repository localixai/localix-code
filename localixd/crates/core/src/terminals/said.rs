//! What a terminal's program said beyond its screen (`vt::Said`), taken from the engine after
//! each read of its output and told to the connections that view it, each a notification of its
//! own (`_ai.localix/terminals/title`, `folder`, `bell`, `clipboard`, `notice`, `status`,
//! `step`), and the process the system says is in front of it (`foreground`). What lasts (the
//! title, the folder, the status records, the process in front) is also kept, for `list`.
//!
//! Who hears (S1): a viewer that may reach the terminal now, as for its frames. A copy for the
//! clipboard (OSC 52) goes to one viewer alone, the one whose view has the keyboard (its last
//! focus event was on): a program's output never writes the clipboard of a device the person is
//! not at, and with no view in focus it goes nowhere. The daemon never writes a clipboard itself.
//! The words are the program's: plain and bounded by the engine, shown as text, never acted on.

use localixd_contracts::ext::terminal_events::{
    FOREGROUND_ARG, FOREGROUND_ARGS, TerminalBell, TerminalClipboard, TerminalFolder,
    TerminalForeground, TerminalForegroundChanged, TerminalNotice, TerminalStatuses, TerminalStep,
    TerminalStepKind, TerminalTitle,
};
use localixd_contracts::wire::{Count, Open, SafeInt};
use localixd_vt::{Engine, Said, Step};
use serde::Serialize;

use super::terminal::{Command, Terminal};
use crate::World;
use crate::io::Foreground;

impl Terminal {
    /// Takes what its program said since the last read and acts on each, in order.
    pub(super) fn hear(&mut self, world: &mut World) {
        for said in Engine::said(&mut self.screen) {
            match said {
                Said::Title(title) => self.titled(world, Some(title).filter(|t| !t.is_empty())),
                Said::Cwd(said) => self.moved(world, folder(&said)),
                Said::Bell => {
                    let bell = TerminalBell {
                        terminal_id: self.id.clone(),
                    };
                    self.tell(world, "_ai.localix/terminals/bell", &bell);
                }
                Said::Copied(text) => self.copied(world, text),
                Said::Notice(notice) => {
                    let notice = TerminalNotice {
                        terminal_id: self.id.clone(),
                        title: Some(notice.title).filter(|title| !title.is_empty()),
                        body: notice.body,
                    };
                    self.tell(world, "_ai.localix/terminals/notice", &notice);
                }
                Said::Status(status) => {
                    if self.records.report(status) {
                        self.tell_status(world);
                    }
                }
                Said::Step(step) => self.stepped(world, step),
                Said::Reset => {
                    self.command = Command::Idle;
                    self.titled(world, None);
                    self.moved(world, None);
                    if self.records.clear() {
                        self.tell_status(world);
                    }
                }
            }
        }
    }

    /// The person is at the terminal (a client typed into it, or its view gained the keyboard):
    /// what was done or failed is read.
    pub(super) fn seen(&mut self, world: &mut World) {
        if self.records.seen() {
            self.tell_status(world);
        }
    }

    /// Its program ended: what was at work or waiting is over.
    pub(super) fn over(&mut self, world: &mut World) {
        self.command = Command::Idle;
        if self.records.over() {
            self.tell_status(world);
        }
    }

    fn titled(&mut self, world: &mut World, title: Option<String>) {
        if self.title == title {
            return;
        }
        self.title = title;
        let told = TerminalTitle {
            terminal_id: self.id.clone(),
            title: self.title.clone().unwrap_or_default(),
        };
        self.tell(world, "_ai.localix/terminals/title", &told);
    }

    fn moved(&mut self, world: &mut World, folder: Option<String>) {
        if self.folder == folder {
            return;
        }
        self.folder = folder;
        let told = TerminalFolder {
            terminal_id: self.id.clone(),
            folder: self.folder.clone(),
        };
        self.tell(world, "_ai.localix/terminals/folder", &told);
    }

    /// A copy for the clipboard, to the viewer in focus alone, while it may reach the terminal.
    fn copied(&self, world: &mut World, text: String) {
        let Some(conn) = self.focused.filter(|conn| self.viewers.contains_key(conn)) else {
            return;
        };
        if !self.reachable(world, conn) {
            return;
        }
        let copy = TerminalClipboard {
            terminal_id: self.id.clone(),
            text,
        };
        if let Ok(params) = world.serialized(&copy) {
            world.notify(conn, "_ai.localix/terminals/clipboard", params);
        }
    }

    /// A step its shell reported: a prompt, a command started, the command it started ended.
    fn stepped(&mut self, world: &mut World, step: Step) {
        let (kind, exit, ran) = match step {
            Step::Prompt => {
                if self.records.over() {
                    self.tell_status(world);
                }
                (TerminalStepKind::Prompt, None, None)
            }
            Step::Input => return,
            // Said once per command: a shell that says it twice ran one command.
            Step::Output if self.command != Command::Idle => return,
            Step::Output => {
                self.command = Command::Running(world.now());
                (TerminalStepKind::CommandStarted, None, None)
            }
            Step::Ended(code) => {
                // An end with no start is a prompt's own (Enter on an empty line ran nothing).
                let Some(since) = self.command.since() else {
                    return;
                };
                self.command = Command::Idle;
                self.pace.command_ended(since, world.now(), code);
                let ran = world.now().as_millis().saturating_sub(since.as_millis());
                let exit = code.map(SafeInt::from);
                (TerminalStepKind::CommandEnded, exit, Count::new(ran).ok())
            }
        };
        self.met_by_step(world, kind, exit);
        let told = TerminalStep {
            terminal_id: self.id.clone(),
            step: Open::Known(kind),
            exit,
            ran_ms: ran,
        };
        self.tell(world, "_ai.localix/terminals/step", &told);
    }

    /// Another process came to its front: kept for `list` and told, bounded, when it is another.
    pub(super) fn fronted(&mut self, world: &mut World, front: Foreground) {
        let Ok(pid) = Count::new(u64::from(front.pid)) else {
            return;
        };
        let argv = (front.argv.into_iter().take(FOREGROUND_ARGS))
            .map(|mut arg| {
                let end = (0..=FOREGROUND_ARG.min(arg.len()))
                    .rev()
                    .find(|at| arg.is_char_boundary(*at))
                    .unwrap_or(0);
                arg.truncate(end);
                arg
            })
            .collect();
        let foreground = TerminalForeground {
            pid,
            argv,
            cwd: front.cwd,
        };
        if self.foreground.as_ref() == Some(&foreground) {
            return;
        }
        self.foreground = Some(foreground.clone());
        let told = TerminalForegroundChanged {
            terminal_id: self.id.clone(),
            foreground,
        };
        self.tell(world, "_ai.localix/terminals/foreground", &told);
    }

    fn tell_status(&self, world: &mut World) {
        let told = TerminalStatuses {
            terminal_id: self.id.clone(),
            status: self.records.wire(),
        };
        self.tell(world, "_ai.localix/terminals/status", &told);
    }

    /// Sends `method` to every viewer and follower that may reach the terminal now.
    pub(super) fn tell(&self, world: &mut World, method: &'static str, value: &impl Serialize) {
        let Ok(params) = world.serialized(value) else {
            return;
        };
        for conn in self.hearers(world) {
            if self.reachable(world, conn) {
                world.notify(conn, method, params.clone());
            }
        }
    }
}

/// The folder a shell said: a `file://` address with its path's escapes decoded, or an
/// absolute path; none when it cleared it or said something else (a relative path, a control
/// character, bytes that are not text).
fn folder(said: &str) -> Option<String> {
    let path = match said.strip_prefix("file://") {
        // The host is the machine's own name; the path starts at its first slash.
        Some(rest) => decoded(rest.split_at(rest.find('/')?).1)?,
        None => said.to_owned(),
    };
    let fine = path.starts_with('/') && !path.chars().any(char::is_control);
    fine.then_some(path)
}

/// `text` with its `%xx` escapes decoded; none when one is broken or the bytes are not text.
fn decoded(text: &str) -> Option<String> {
    let mut bytes = Vec::with_capacity(text.len());
    let mut rest = text.bytes();
    while let Some(byte) = rest.next() {
        if byte != b'%' {
            bytes.push(byte);
            continue;
        }
        let high = char::from(rest.next()?).to_digit(16)?;
        let low = char::from(rest.next()?).to_digit(16)?;
        bytes.push(u8::try_from(high * 16 + low).ok()?);
    }
    String::from_utf8(bytes).ok()
}

#[cfg(test)]
mod tests {
    use super::folder;

    #[test]
    fn a_folder_is_read_from_an_address_or_a_path() {
        let read = |said: &str| folder(said);
        assert_eq!(read("file://box/home/a%20b").as_deref(), Some("/home/a b"));
        assert_eq!(read("file:///tmp").as_deref(), Some("/tmp"));
        assert_eq!(read("/srv/x").as_deref(), Some("/srv/x"));
        assert_eq!(read("file://box/%D0%B4").as_deref(), Some("/д"));
        for refused in [
            "",
            "relative",
            "file://box",
            "file://box/%zz",
            "file:///a%0ab",
        ] {
            assert_eq!(read(refused), None, "{refused:?}");
        }
    }
}
