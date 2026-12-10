//! A terminal's tab: starting a program in a session (a terminal of localixd's), typing into it,
//! reading its screen.

mod daemon;
pub(super) use daemon::shared as daemon_client;
mod listen;
mod person;
mod room;

pub(super) use room::{Room, are_open};

use std::sync::Arc;
use std::sync::atomic::Ordering;

use serde_json::Value;

use crate::feed::{Entity, Op};
use crate::terminal::daemon::{Client, Refused};
use crate::terminal::{DEFAULT_WAIT, Opening, Session, Since, Until, View};

use super::args::{strings, text, waits};
use super::{Call, Desk, Output};

/// The most text one `input` types, and the most keys one call presses.
const MAX_INPUT: usize = 4096;
const MAX_KEYS: usize = 64;

impl Desk {
    /// Start `args["command"]` (the person's shell without one) in a new session. The id is
    /// returned when the program is still running after the wait; one that ended is not kept.
    pub(super) fn open_term(
        &self,
        call: &Call,
        args: &Value,
    ) -> Result<(Option<u32>, Output), String> {
        let dir = term_dir(call, args);
        if !dir.is_dir() {
            return Err(format!("{} is not a directory", dir.display()));
        }
        let group = crate::projects::key(call.project.id);
        // Opened from a terminal, it is a session of its own and leaves the window to that one.
        let aside = self.quiet(call);
        let (id, session) = self.start_session(
            text(args, "command").unwrap_or(""),
            &dir,
            call.vars,
            (&group, aside),
            "",
        )?;
        let wanted = text(args, "wait_for");
        let most = waits(args, DEFAULT_WAIT);
        let until = session.wait(wanted, Since::Opened, most);
        let output = Output {
            report: until.said(wanted, most),
            state: Some(session.snapshot()),
            shot: None,
            missed: until.missed(wanted),
        };
        if until == Until::Exited {
            self.drop_session(id);
            return Ok((None, output));
        }
        Ok((Some(id), output))
    }

    /// A session in a tab of the window (where there is one), its id and handle. The tab is of
    /// project `group`; `aside`, it opens beside the tab in sight and does not take the window.
    /// `vars`, the environment of the agent that asked for it, is the whole of its shell's (the
    /// agent's terminal runs as the agent does); without them, the daemon's own.
    pub(super) fn start_session(
        &self,
        command: &str,
        dir: &std::path::Path,
        vars: Option<&[(String, String)]>,
        (group, aside): (&str, bool),
        before: &str,
    ) -> Result<(u32, Arc<Session>), String> {
        let _starting = crate::lock(&self.starting);
        let client = self.terminals()?;
        let opening = Opening {
            command,
            dir,
            before,
            env: vars,
        };
        let session = match Session::open(&client, &opening) {
            Err(refused) if refused.no_room() => {
                // Room is made only of a terminal whose program ended: a program that runs is
                // never ended for another, whatever became of its tab.
                let Some(ended) = self.ended_session(group) else {
                    return Err(self.no_room(group, command, &refused));
                };
                // Its tab goes as any closed one: no longer anyone's, closed in the ledger.
                self.let_go(&format!("t{ended}"));
                self.drop_session(ended);
                Session::open(&client, &opening)
            }
            opened => opened,
        };
        let session = match session {
            Ok(session) => Arc::new(session),
            Err(refused) if refused.no_room() => return Err(self.no_room(group, command, &refused)),
            Err(refused) => return Err(format!("could not start it: {refused}")),
        };
        let id = self.next_terminal.fetch_add(1, Ordering::SeqCst);
        if let Some(view) = self.view(id, command, (group, aside), &session) {
            session.keep_view(view);
        }
        self.hear_session(id, &session, dir);
        crate::lock(&self.session_groups).insert(id, group.to_string());
        crate::lock(&self.sessions).insert(id, Arc::clone(&session));
        if self.room.opened(group) {
            self.feed.record(&Entity::Room, Op::Upserted);
        }
        Ok((id, session))
    }

    /// The connection terminals open over: this desk's own, where a test gave it one, else the
    /// app's one connection to localixd (in a unit test, the tests' shared stand-in for it).
    pub(super) fn terminals(&self) -> Result<Client, String> {
        #[cfg(test)]
        let shared = || Some(crate::testing::shared_terminals());
        #[cfg(not(test))]
        let shared = || daemon::shared().cloned();
        (self.terminals.get().cloned().or_else(shared))
            .ok_or_else(|| "no terminal can open: localixd's folder is not known".to_owned())
    }

    /// Terminals open over `client` from now on: a test's stand-in for localixd.
    #[cfg(test)]
    pub(super) fn open_terminals_on(&self, client: Client) {
        let _ = self.terminals.set(client);
    }

    /// Localix's daemon `refused` a terminal of project `group` running `command` for want of
    /// room: kept for the Event Center, and the words that say so.
    fn no_room(&self, group: &str, command: &str, refused: &Refused) -> String {
        log::info!("localixd has no room for another terminal: {refused}");
        let open = crate::lock(&self.sessions).len();
        let words = self.room.refuse(group, command, open);
        self.feed.record(&Entity::Room, Op::Upserted);
        words
    }

    /// The tab that shows session `id`, where a window shows: the window draws the session in
    /// it, woken as its screen changes; the session holds it, and closes it as it closes.
    fn view(
        &self,
        id: u32,
        command: &str,
        (group, aside): (&str, bool),
        session: &Arc<Session>,
    ) -> Option<View> {
        let browser = self.browser.as_ref()?;
        let shown = if command.trim().is_empty() {
            "shell"
        } else {
            command.trim()
        };
        // Named by what it runs: its key (`t3`) already says which terminal it is.
        let title = format!("desk · {shown}");
        browser.group(&format!("t{id}"), group);
        if aside {
            browser.aside(&format!("t{id}"));
        }
        let panel = browser.term(id, &title, Arc::clone(session) as _);
        let wake = panel.waker();
        session.on_changed(move || {
            let _ = wake();
        });
        Some(Box::new(panel))
    }

    /// The session of project `group` to let go of for a new one of it when the room is full:
    /// the oldest whose program ended. None while every one runs; another project's terminals
    /// are never let go of for this one's.
    fn ended_session(&self, group: &str) -> Option<u32> {
        let groups = crate::lock(&self.session_groups).clone();
        let sessions = crate::lock(&self.sessions);
        (sessions.iter())
            .filter(|(id, session)| {
                session.ended() && groups.get(id).is_some_and(|started| started == group)
            })
            .map(|(id, _)| *id)
            .min()
    }

    fn drop_session(&self, id: u32) {
        let session = crate::lock(&self.sessions).remove(&id);
        crate::lock(&self.session_groups).remove(&id);
        if let Some(session) = session {
            session.close();
        }
        if let Some(browser) = &self.browser {
            browser.detail(&format!("t{id}"), None);
            browser.working(&format!("t{id}"), None);
        }
    }

    pub(super) fn session(&self, id: u32) -> Result<Arc<Session>, String> {
        crate::lock(&self.sessions)
            .get(&id)
            .cloned()
            .ok_or_else(|| format!("there is no terminal t{id}: it was closed"))
    }

    /// Type into session `id` and read what it shows.
    /// A terminal's screen as text, and the picture of it its view draws, where the window
    /// draws one (a tab out of sight too).
    pub(super) fn shoot_term(&self, id: u32) -> Result<Output, String> {
        let state = Some(self.session(id)?.snapshot());
        let shot = (self.browser.as_ref()).and_then(|browser| browser.term_shot(id).ok());
        let report = match shot {
            Some(_) => "A picture of the terminal; its screen as text is below.",
            None => "A terminal is read as text: its screen is below.",
        };
        Ok(Output {
            report: report.into(),
            state,
            shot,
            missed: false,
        })
    }

    pub(super) fn interact_term(&self, id: u32, args: &Value) -> Result<Output, String> {
        let session = self.session(id)?;
        let input = args.get("input").and_then(Value::as_str).unwrap_or("");
        if input.len() > MAX_INPUT {
            return Err(format!(
                "`input` is at most {MAX_INPUT} bytes: type it in parts"
            ));
        }
        let wanted = text(args, "wait_for");
        let keys = strings(args, "keys");
        let typing = !input.is_empty() || !keys.is_empty();
        if keys.len() > MAX_KEYS {
            return Err(format!("`keys` is at most {MAX_KEYS}: press them in parts"));
        }
        if typing {
            session.type_in(input, &keys)?;
        }
        // A read alone (nothing typed, nothing to wait for, no time asked) is the screen now.
        let read = !typing && wanted.is_none() && args.get("yield_ms").is_none();
        let most = waits(args, DEFAULT_WAIT);
        // The text is counted from the last input, its own echo with it: the wait is for the
        // program's answer, which may have come before the wait began.
        let until = (!read).then(|| session.wait(wanted, Since::Typed, most));
        Ok(Output {
            report: until.map_or_else(
                || "The screen now.".into(),
                |until| until.said(wanted, most),
            ),
            state: Some(session.snapshot()),
            shot: None,
            missed: until.is_some_and(|until| until.missed(wanted)),
        })
    }

    pub(super) fn close_term(&self, id: u32) -> Result<String, String> {
        if !crate::lock(&self.sessions).contains_key(&id) {
            return Err(format!("there is no terminal t{id}"));
        }
        self.drop_session(id);
        Ok(format!("Closed t{id}."))
    }
}

/// Where a terminal `args` asks for starts: its `workdir`, from the caller's directory.
pub(super) fn term_dir(call: &Call, args: &Value) -> std::path::PathBuf {
    match text(args, "workdir") {
        Some(dir) => call.cwd.join(dir),
        None => call.cwd.to_path_buf(),
    }
}

#[cfg(test)]
#[path = "term_tests.rs"]
mod tests;
