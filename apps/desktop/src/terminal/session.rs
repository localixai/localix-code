//! A terminal session: a terminal of localixd's (`_ai.localix/terminals/*`), whose program the
//! daemon runs and whose screen it keeps, wherever the daemon is. The session is what the app
//! holds of it: the frames it is sent, drawn by a view through `surface::Surface` (`surface.rs`);
//! what the daemon tells besides them (`heard.rs`): the title, the folder, the process in front,
//! the shell's steps (`shell.rs`), notes, status (`status.rs`), bell and copies; and what is the
//! viewer's alone: what the person has seen (`told.rs`), the offer beside the prompt, the tab that
//! shows it. An agent types into it (`input.rs`), reads it (`read.rs`) and waits on it
//! (`wait.rs`), each wait woken by what the daemon tells, never by asking it again.

use std::path::Path;
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::Duration;

mod heard;
mod input;
mod read;
mod shell;
mod status;
mod surface;
mod told;
mod wait;

pub(super) use read::ended_words;
pub use shell::Ended;

use super::daemon::client::{ANSWER_MOST, Client, Listener};
use super::daemon::screen::Screen;
use super::daemon::{Refused, params, wire};
use super::{COLUMNS, ROWS};

/// What a terminal opens with: `command`, run as the person's shell runs a line (empty: their
/// shell itself), in `dir`; its screen showing `before` first, dimmed (the last screen of the
/// terminal it takes the place of, restored); and `env`, the whole environment its shell runs
/// with (an agent's own, for a terminal it opens), else the daemon's.
#[derive(Clone, Copy)]
pub struct Opening<'a> {
    pub command: &'a str,
    pub dir: &'a Path,
    pub before: &'a str,
    pub env: Option<&'a [(String, String)]>,
}

/// What shows a session in the window (its tab): held while the session is open and let go of
/// as it closes, which closes the tab.
pub type View = Box<dyn Send + Sync>;

/// The longest a call waits when it names no limit.
pub const DEFAULT_WAIT: Duration = Duration::from_secs(10);

/// Hears a change with no words of its own.
type Heard = Arc<dyn Fn() + Send + Sync>;

/// What the session keeps of its terminal, under one lock.
struct State {
    screen: Screen,
    /// Counts the frames taken in, so a wait knows something changed, and when the last came.
    version: u64,
    /// The program ended (or the terminal is lost), and how, when known.
    ended: bool,
    status: Option<i32>,
    closed: bool,
    view: Option<View>,
    shell: shell::Shell,
    heard: heard::Heard,
    told: told::Told,
    records: super::status::Records,
    /// Told as the records change, and how many changes it was told of.
    on_status: Option<Heard>,
    statused: u64,
    viewed: surface::Viewed,
    on_end: Option<Box<dyn FnOnce() + Send>>,
    /// Told as the screen changes: a view draws its next frame then.
    on_changed: Option<Heard>,
}

struct Shared {
    state: Mutex<State>,
    /// Woken by everything the daemon tells: what waits looks again.
    wake: Condvar,
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, State> {
        crate::lock(&self.state)
    }

    /// Whoever waits is woken, and the view told to draw.
    fn changed(&self) {
        self.wake.notify_all();
        let heard = self.lock().on_changed.clone();
        if let Some(heard) = heard {
            heard();
        }
    }

    /// The program ended with `status`, or the terminal is gone: told once, to whoever hears
    /// its end, and the view.
    fn end(&self, status: Option<i32>) {
        let heard = {
            let mut state = self.lock();
            if state.ended {
                None
            } else {
                state.ended = true;
                state.status = status;
                state.screen.end(status);
                state.on_end.take()
            }
        };
        if let Some(heard) = heard {
            heard();
        }
        self.changed();
    }
}

/// One terminal session.
pub struct Session {
    command: String,
    client: Client,
    /// The daemon's id of the terminal.
    id: String,
    shared: Arc<Shared>,
    /// The client holds its listener weakly: this is what keeps it while the session is open.
    _listener: Arc<dyn Listener>,
}

/// Where the text a wait looks for counts from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Since {
    /// The terminal's start: a text it shows already ends the wait at once (the wait of an
    /// opening, whose program may have printed before the wait reached the daemon).
    Opened,
    /// The wait's start: only a text shown once more ends it.
    Now,
    /// The last typing into the terminal, the input's own echo with it.
    Typed,
}

/// How a wait ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Until {
    Matched,
    Settled,
    /// The time ran out; with no text named, the output was still changing.
    Deadline,
    Exited,
    /// The shell said the command typed into it ended: with what code, after how long.
    Finished(Ended),
    /// The time ran out with the shell's command still at work.
    Running,
    /// The program reads a line it does not show (a password): it goes on only once that is
    /// typed, so the wait is not sat out.
    Asking,
}

impl Session {
    /// The id of the terminal of the daemon behind `client` that process `pid` runs in: the one
    /// whose program the process is or descends from (the daemon walks its parents); none when
    /// no terminal it may reach is, or the daemon could not say.
    #[must_use]
    pub fn of_process(client: &Client, pid: u32) -> Option<String> {
        let answer = client.call(wire::OF_PROCESS, &params::of_process(pid));
        let answer = answer.inspect_err(|why| log::info!("which terminal {pid} runs in: {why}"));
        let found: wire::TerminalsOfProcessResult = serde_json::from_value(answer.ok()?).ok()?;
        found.terminal_id
    }

    /// A terminal of the daemon behind `client`, opened as `opening` says.
    ///
    /// # Errors
    /// What the daemon answered (no grant, no room for another terminal, no such folder), or
    /// why it could not be reached.
    pub fn open(client: &Client, opening: &Opening<'_>) -> Result<Self, Refused> {
        let command = opening.command;
        let opened = params::Opened {
            cwd: opening.dir,
            size: (COLUMNS, ROWS),
            command: Some(command.trim()).filter(|command| !command.is_empty()),
            restore: Some(opening.before).filter(|before| !before.trim().is_empty()),
            env: opening.env,
        };
        let answer = client.refusable(wire::OPEN, &params::open(&opened), ANSWER_MOST)?;
        let opened: wire::TerminalsOpenResult = serde_json::from_value(answer)
            .map_err(|why| Refused::from(format!("open's answer: {why}")))?;
        let shared = Arc::new(Shared {
            state: Mutex::new(State {
                screen: Screen::default(),
                version: 0,
                ended: false,
                status: None,
                closed: false,
                view: None,
                shell: shell::Shell::default(),
                heard: heard::Heard::default(),
                told: told::Told::default(),
                records: super::status::Records::default(),
                on_status: None,
                statused: 0,
                viewed: surface::Viewed::sized((COLUMNS, ROWS)),
                on_end: None,
                on_changed: None,
            }),
            wake: Condvar::new(),
        });
        let listener: Arc<dyn Listener> = Arc::clone(&shared) as _;
        let session = Self {
            command: command.to_string(),
            client: client.clone(),
            id: opened.terminal_id,
            shared,
            _listener: Arc::clone(&listener),
        };
        // The frames that came before the answer was read had no one to hear them: attached
        // with its listener in place, the terminal is sent its whole screen and what its
        // program said. From here a failure drops the session, which closes the terminal.
        client.listen(&session.id, Arc::downgrade(&listener));
        client.refusable(wire::ATTACH, &params::attach(&session.id), ANSWER_MOST)?;
        Ok(session)
    }

    /// The daemon's id of the terminal.
    #[must_use]
    pub fn id(&self) -> &str {
        &self.id
    }

    pub fn command(&self) -> &str {
        &self.command
    }

    pub fn ended(&self) -> bool {
        self.shared.lock().ended
    }

    /// How the program ended, once it has: its exit code (128 and the signal), when known.
    pub fn status(&self) -> Option<i32> {
        self.shared.lock().status
    }

    /// `heard` once the program ends: now, if it has.
    pub fn on_end(&self, heard: impl FnOnce() + Send + 'static) {
        let mut state = self.shared.lock();
        if state.ended {
            drop(state);
            heard();
        } else {
            state.on_end = Some(Box::new(heard));
        }
    }

    /// `view` shows the session from now on: held while it is open and let go of as it closes,
    /// at once when it closed already.
    pub fn keep_view(&self, view: View) {
        let mut state = self.shared.lock();
        if state.closed {
            drop(state);
            drop(view);
            return;
        }
        let before = state.view.replace(view);
        drop(state);
        drop(before);
    }

    /// `heard` each time the screen changes, and once as the program ends.
    pub fn on_changed(&self, heard: impl Fn() + Send + Sync + 'static) {
        self.shared.lock().on_changed = Some(Arc::new(heard));
    }

    /// End the program and its tab, once: the daemon ends the program and every process it
    /// started, and lets the terminal go. Whoever hears its end is told now.
    pub fn close(&self) {
        let view = {
            let mut state = self.shared.lock();
            if std::mem::replace(&mut state.closed, true) {
                return;
            }
            state.view.take()
        };
        drop(view);
        self.client.forget(&self.id);
        self.client.tell(wire::CLOSE, &params::close(&self.id));
        self.shared.end(None);
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.close();
    }
}

/// A short pause with no event to wait on: between a paste and its Enter.
#[expect(
    clippy::disallowed_methods,
    reason = "a short pause with no event to wait on: between a paste and its Enter"
)]
fn nap(ms: u64) {
    std::thread::sleep(Duration::from_millis(ms));
}

#[cfg(test)]
#[path = "session_tests.rs"]
mod tests;
