//! One open terminal as the core keeps it: what it runs and where, its size, the need a device
//! must meet to reach it (S1), its screen (`vt`'s engine, fed every byte its
//! program writes; its one drawer), the connections that view it, each with its own view of it
//! (`view.rs`), where its program stands, and what its program said of itself (its title, its
//! shell's folder, its status records, `said.rs`), and what its waits read of it (`settle.rs`). A connection going away only stops viewing (as a
//! client leaving a session never cancels its turn, D6).

use std::collections::BTreeMap;

use localixd_contracts::access::Decision;
use localixd_contracts::ext::terminal_events::TerminalForeground;
use localixd_contracts::ext::terminals::{
    Cells, TerminalEnd, TerminalEntry, TerminalExited, TerminalSource,
};
use localixd_contracts::ids::{DeviceId, TerminalId};
use localixd_contracts::time::Now;
use localixd_contracts::wire::{SafeInt, True};
use localixd_vt::{CellPixels, Engine, Frame, Ghostty};

use super::records::Records;
use super::screen::Ids;
use super::settle::Pace;
use super::view::{Look, Viewer};
use super::waits::Waits;
use crate::access::{Need, decision_for};
use crate::input::Ended;
use crate::io::TerminalCall;
use crate::{ConnId, Peer, World};

/// `_ai.localix/terminals/exited`.
const EXITED: &str = "_ai.localix/terminals/exited";

/// Where a terminal's program stands.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Life {
    /// It runs.
    Running,
    /// It ended; the terminal stays until it is closed, so its last screen can be seen.
    Ended(Ended),
    /// It was closed while it ran: its end is awaited, then the terminal is forgotten.
    Closing,
}

/// Where a terminal's shell stands between its marks: a command it said started and has not said
/// ended is running.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Command {
    /// At its prompt, or it set no marks.
    Idle,
    /// Running a command, since then.
    Running(Now),
}

impl Command {
    /// Since when a command runs, while one does.
    pub(super) const fn since(self) -> Option<Now> {
        match self {
            Self::Idle => None,
            Self::Running(since) => Some(since),
        }
    }
}

/// One open terminal.
pub(super) struct Terminal {
    pub(super) id: TerminalId,
    pub(super) source: TerminalSource,
    pub(super) cwd: String,
    pub(super) cols: Cells,
    pub(super) rows: Cells,
    /// What a device needs to reach it (`reachable`).
    pub(super) need: Need,
    pub(super) opener: DeviceId,
    /// The connection that opened it: a sign-in's terminal is its alone.
    pub(super) opened_by: ConnId,
    pub(super) screen: Ghostty,
    /// The screen's one drawer: the engine keeps one set of changed rows.
    pub(super) view: <Ghostty as Engine>::View,
    /// What it draws into, kept so its rows' memory is reused.
    pub(super) frame: Frame,
    /// The look the engine is set to now, and the one its drawer last drew: a drawing with
    /// another is whole (`frames.rs`).
    pub(super) shown: Option<Look>,
    pub(super) rendered: Option<Look>,
    /// The wire ids of its rows.
    pub(super) ids: Ids,
    /// A pointer's button is down for its program.
    pub(super) held: bool,
    /// A client typed into it since its last frame: the next output is drawn at once.
    pub(super) typed: bool,
    pub(super) viewers: BTreeMap<ConnId, Viewer>,
    /// The screen changed since its viewers were last sent a frame.
    pub(super) changed: bool,
    pub(super) life: Life,
    /// The title its program set; none while it set none.
    pub(super) title: Option<String>,
    /// The folder its shell says it is in; none while it said none.
    pub(super) folder: Option<String>,
    /// What its program says it is doing.
    pub(super) records: Records,
    /// Where its shell stands between the marks it sets.
    pub(super) command: Command,
    /// The viewer whose view has the keyboard: its last focus event was on.
    pub(super) focused: Option<ConnId>,
    /// The process in front of it, as last told; none before one is and once its program ended.
    pub(super) foreground: Option<TerminalForeground>,
    /// The waits on it not yet answered (`waits.rs`).
    pub(super) waits: Waits,
    /// What its settled waits read of it (`settle.rs`).
    pub(super) pace: Pace,
    /// Its program's process id, once the system said it started.
    pub(super) pid: Option<u32>,
    /// A cell's size in a view's pixels, as a client last said it (0, never said).
    pub(super) cell: CellPixels,
}

impl std::fmt::Debug for Terminal {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Terminal")
            .field("id", &self.id)
            .field("viewers", &self.viewers.len())
            .field("life", &self.life)
            .finish_non_exhaustive()
    }
}

impl Terminal {
    /// Whether the device of `conn` may reach it: one whose grant allows what opening it needed,
    /// now (a grant is read anew each time, S1), and the device that opened it also while its
    /// grant asks, as it was let open by a manager's yes. A sign-in's
    /// terminal is reached by the connection that opened it alone, held to its grant the same
    /// way: what it shows (a code, a link that signs the harness in) is that person's, on that
    /// device, and no other device lists, views, reads or types into it, whatever it may do.
    pub(super) fn reachable(&self, world: &World, conn: ConnId) -> bool {
        if self.is_sign_in() && conn != self.opened_by {
            return false;
        }
        world.peers().get(conn).is_some_and(|peer| {
            let grant = peer.grant();
            match decision_for(grant, &self.need, false) {
                Decision::Allow => true,
                Decision::Ask => grant.device == self.opener,
                Decision::Deny => false,
            }
        })
    }

    /// Ends its program while it runs: its place is given back once the program's end is told.
    pub(super) fn close(&mut self, world: &mut World) {
        world.terminal(TerminalCall::Close(self.id.clone()));
        self.life = Life::Closing;
    }

    /// Whether it is a harness's sign-in, its opening connection's alone.
    const fn is_sign_in(&self) -> bool {
        matches!(self.source, TerminalSource::SignIn { .. })
    }

    /// Whether `conn` is of the device that opened it, and for a sign-in the very connection
    /// that did (`reachable`).
    fn opened_on(&self, world: &World, conn: ConnId) -> bool {
        let of_opener = |peer: &Peer| peer.grant().device == self.opener;
        (!self.is_sign_in() || conn == self.opened_by)
            && world.peers().get(conn).is_some_and(of_opener)
    }

    /// `conn` no longer views it: its view goes, and the keyboard with it.
    pub(super) fn unview(&mut self, conn: ConnId) {
        self.viewers.remove(&conn);
        if self.focused == Some(conn) {
            self.focused = None;
        }
    }

    /// `conn` views it from now on, and is sent the whole screen at once. A connection already
    /// viewing is sent the whole screen again, its view, selection and find kept.
    pub(super) fn view(&mut self, world: &mut World, conn: ConnId) {
        self.viewers.entry(conn).or_default().full = true;
        self.send_frames(world);
    }

    /// Sets the engine to `look`, unless it is set to it.
    pub(super) fn show(&mut self, look: Look) {
        if self.shown != Some(look) {
            look.show(&mut self.screen);
            self.shown = Some(look);
        }
    }

    /// How its program ended, as the wire says it; none while it runs.
    pub(super) fn end(&self) -> Option<TerminalEnd> {
        match &self.life {
            Life::Ended(ended) => Some(TerminalEnd {
                code: ended.code.map(SafeInt::from),
                signal: ended.signal.map(SafeInt::from),
            }),
            Life::Running | Life::Closing => None,
        }
    }

    /// It as `_ai.localix/terminals/list` gives it.
    pub(super) fn entry(&self) -> TerminalEntry {
        TerminalEntry {
            terminal_id: self.id.clone(),
            source: self.source.clone().into(),
            cwd: self.cwd.clone(),
            cols: self.cols,
            rows: self.rows,
            exited: self.end(),
            title: self.title.clone(),
            folder: self.folder.clone(),
            status: (!self.records.is_empty()).then(|| self.records.wire()),
            foreground: self.foreground.clone(),
            secret: self.secret().then_some(True),
        }
    }

    /// Its program ended: every viewer is sent the last frame (one it held back included), what
    /// was at work is over, then each is told.
    pub(super) fn ended(&mut self, world: &mut World, ended: Ended) {
        self.life = Life::Ended(ended);
        self.foreground = None;
        self.pid = None;
        self.typing_now(world, None);
        Engine::let_go_if_due(&mut self.screen, Now::from_millis(u64::MAX));
        self.send_frames(world);
        self.over(world);
        self.waits_end(world);
        for conn in self.hearers(world) {
            self.tell_exited(world, conn);
        }
    }

    /// Who hears what its program says beyond its screen: its viewers, and every connection
    /// that follows the terminals (`_ai.localix/terminals/follow`); each still only while it may
    /// reach it (S1), which the teller checks.
    pub(super) fn hearers(&self, world: &World) -> Vec<ConnId> {
        let mut hearers: Vec<ConnId> = self.viewers.keys().copied().collect();
        for conn in world.peers().matching(Peer::follows_terminals) {
            if !hearers.contains(&conn) {
                hearers.push(conn);
            }
        }
        hearers
    }

    /// Tells `conn` how its program ended, once it has and while `conn` may reach it. That it was
    /// closed is told its opener (`opened_on`) whatever its grant is by then: a shell or a sign-in
    /// closed because its device is refused it (`regrant.rs`) must leave its client's window too.
    pub(super) fn tell_exited(&self, world: &mut World, conn: ConnId) {
        let Some(end) = self.end() else {
            return;
        };
        let closed = matches!(&self.life, Life::Ended(ended) if ended.stopped);
        let told = self.reachable(world, conn) || (closed && self.opened_on(world, conn));
        if !told {
            return;
        }
        let exited = TerminalExited {
            terminal_id: self.id.clone(),
            code: end.code,
            signal: end.signal,
            closed: closed.then_some(True),
        };
        world.tell([conn], EXITED, &exited);
    }
}
