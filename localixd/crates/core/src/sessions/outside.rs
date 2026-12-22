//! A live session's file, compared at use: the agent's own files are the truth of a session's
//! history, and what the daemon keeps of it (the stream's book, the harness's memory of an open
//! session) is trusted only while the file is as the daemon's own work left it.
//!
//! No harness's folder is followed (LXD-051). When the daemon's own work in a session goes quiet
//! (its last update, a turn's end, an opening), the file's print is taken [`OWN_WRITES_MS`] later,
//! one due moment per session (E5): the first time by looking the file up by the harness's id
//! under its folder (`ReadCall::Find`), then by its path. Before an open, idle session is used
//! again (a client joins it, a prompt is put to it), its file is printed and compared: the same
//! goes on with nothing asked of the harness; another is a session continued outside, so what was
//! kept of it is dropped and it is closed in its harness, whose next opening replays the file.
//! Nothing known to compare (a harness whose folder is not known, a file not found) leaves the
//! session as it is.

use std::time::Duration;

use localixd_contracts::ids::SessionId;
use localixd_contracts::time::Now;
use serde_json::json;

use super::live::Live;
use super::{Due, Sessions, Wait, Waiting};
use crate::effect::{Level, Log};
use crate::harnesses::HarnessEntry;
use crate::io::{FindAsk, Found, Print, ReadCall};
use crate::{World, machine};

/// How long after the daemon or its harness last did something in a session its file is still
/// taken as theirs to write: a harness flushes a turn's last lines within a second, with room to
/// spare.
pub const OWN_WRITES_MS: u64 = 3_000;

/// A live session's file as the daemon last knew it.
#[derive(Debug, Clone, Default, PartialEq)]
pub(super) struct Seen {
    /// Its path, once found.
    pub(super) path: Option<String>,
    /// Its print once the daemon's own work in it went quiet; none while that work runs or
    /// before the file was found.
    pub(super) print: Option<Print>,
    /// When its print is due: a moment after the daemon's own work in it went quiet.
    pub(super) settle_at: Option<Now>,
    /// When it was last found unchanged at use: the work queued behind that check goes on in
    /// the same step without printing it again.
    checked: Option<Now>,
    /// Whether it was found unchanged as its harness is told to let the session go: what is
    /// written until that is done is the harness's own (`let_go.rs`).
    pub(super) let_go: bool,
    /// What its harness said of the session, once it is no longer served (`remembered.rs`).
    pub(super) said: super::remembered::Said,
}

/// Something of the daemon's own runs in the session, or ran a moment ago: its file is still
/// being written by its harness for it.
fn own_now(live: &Live, now: Now) -> bool {
    live.busy()
        || !live.asks.is_empty()
        || live
            .spoke_at
            .is_some_and(|at| now <= at.after(Duration::from_millis(OWN_WRITES_MS)))
}

impl Sessions {
    /// Compares the files of every harness that can run here and names its sessions folder:
    /// their idle sessions are held open when left, and served from what was kept while their
    /// files say nothing changed.
    #[must_use]
    pub fn following(mut self, harnesses: &[HarnessEntry]) -> Self {
        self.follow(harnesses);
        self
    }

    /// The harnesses in `harnesses` that can run here and name their sessions folder: at boot,
    /// and after each check of the harnesses (one found since).
    pub(super) fn follow(&mut self, harnesses: &[HarnessEntry]) {
        self.follows = harnesses
            .iter()
            .filter(|entry| entry.launch.is_some() && entry.sessions_dir.is_some())
            .map(|entry| entry.summary.id.clone())
            .collect();
    }

    /// The daemon's own work in the session spoke now: its file is its own to write, and its
    /// print is taken once that work has been quiet for [`OWN_WRITES_MS`].
    pub(super) fn settle_later(&mut self, world: &mut World, id: &SessionId) {
        let Some(live) = self.live.get(id) else {
            return;
        };
        if !self.follows.contains(&live.harness) {
            return;
        }
        let at = world.now().after(Duration::from_millis(OWN_WRITES_MS));
        let seen = self.seen.entry(id.clone()).or_default();
        seen.print = None;
        seen.let_go = false;
        seen.settle_at = Some(at);
        self.arm_settle(world);
    }

    /// One timer for the nearest print due, or none.
    pub(super) fn arm_settle(&self, world: &mut World) {
        let next = self.seen.values().filter_map(|seen| seen.settle_at).min();
        let due = machine::Due::Sessions(Due::Settle);
        match next {
            Some(at) => world.arm(at, due),
            None => {
                world.disarm(&due);
            }
        }
    }

    /// The nearest print came due: each session's due by now is taken.
    pub(super) fn settle_due(&mut self, world: &mut World) {
        let now = world.now();
        // Of a session no longer served, a file once found stays while its history does
        // (`remembered.rs`).
        let (live, streams) = (&self.live, &self.streams);
        self.seen.retain(|id, seen| {
            let whole = || streams.get(id).is_some_and(super::stream::Stream::whole);
            live.get(id).is_some() || (seen.path.is_some() && whole())
        });
        let due: Vec<SessionId> = (self.seen.iter())
            .filter(|(_, seen)| seen.settle_at.is_some_and(|at| at <= now))
            .map(|(id, _)| id.clone())
            .collect();
        for id in due {
            self.settle(world, &id);
        }
        self.arm_settle(world);
    }

    /// The moment to take the session's print came: taken now, unless its own work spoke again
    /// (then a moment after that) or runs (then once it goes quiet).
    fn settle(&mut self, world: &mut World, id: &SessionId) {
        let now = world.now();
        let Some(seen) = self.seen.get_mut(id) else {
            return;
        };
        let Some(live) = self.live.get(id) else {
            // No longer served: what its harness wrote as it let it go is all that was to come.
            seen.settle_at = None;
            if let Some(path) = seen.path.clone() {
                let wait = Wait::Settled { id: id.clone() };
                let waiting = machine::Waiting::Sessions(Waiting(wait));
                world.read(ReadCall::Print(path), waiting);
            }
            return;
        };
        if live.busy() || !live.asks.is_empty() {
            seen.settle_at = None;
            return;
        }
        if let Some(at) = live.spoke_at.filter(|_| own_now(live, now)) {
            seen.settle_at = Some(at.after(Duration::from_millis(OWN_WRITES_MS + 1)));
            return;
        }
        seen.settle_at = None;
        let root = world
            .pool()
            .entry(&live.harness)
            .and_then(|entry| entry.sessions_dir.clone());
        let name = live.harness_session.clone();
        let path = seen.path.clone();
        let call = match (path, root) {
            (Some(path), _) => ReadCall::Print(path),
            (None, Some(root)) => ReadCall::Find(FindAsk { root, name }),
            (None, None) => return,
        };
        let wait = Wait::Settled { id: id.clone() };
        world.read(call, machine::Waiting::Sessions(Waiting(wait)));
    }

    /// The file as the daemon's own work left it: kept to compare at use. A print that came
    /// after the work spoke again is not kept: another is due.
    pub(super) fn printed(&mut self, id: &SessionId, path: Option<String>, print: Option<Print>) {
        let Some(seen) = self.seen.get_mut(id) else {
            return;
        };
        // Work that spoke since the print was asked makes it stale: another is due then.
        if seen.settle_at.is_some() || self.live.get(id).is_some_and(Live::busy) {
            return;
        }
        if path.is_some() {
            seen.path = path;
        }
        seen.print = print;
    }

    /// A [`ReadCall::Find`]'s answer: the path and the print, when a file holds the id.
    pub(super) fn found_file(&mut self, id: &SessionId, found: Option<Found>) {
        let (path, print) =
            found.map_or((None, None), |found| (Some(found.path), Some(found.print)));
        self.printed(id, path, print);
    }

    /// Whether the session's file must be compared before an idle session, open in its harness or
    /// remembered whole, is used again: its print is known, nothing of the daemon's own runs in
    /// it, and it was not just found unchanged in this step.
    pub(super) fn to_check(&self, world: &World, id: &SessionId) -> Option<String> {
        let now = world.now();
        self.live
            .get(id)
            .filter(|live| (live.open || self.remembers(id)) && !own_now(live, now))?;
        let seen = self.seen.get(id)?;
        if seen.settle_at.is_some() || seen.print.is_none() || seen.checked == Some(now) {
            return None;
        }
        seen.path.clone()
    }

    /// Whether a print of the session's file is known to compare.
    pub(super) fn printed_file(&self, id: &SessionId) -> bool {
        self.seen.get(id).is_some_and(|seen| {
            seen.settle_at.is_none() && seen.print.is_some() && seen.path.is_some()
        })
    }

    /// Whether the session's file was found unchanged in this very step.
    pub(super) fn just_checked(&self, id: &SessionId, now: Now) -> bool {
        self.seen
            .get(id)
            .is_some_and(|seen| seen.checked == Some(now))
    }

    /// Prints the session's file again before what waits for it is brought in; its queue holds
    /// until the answer (`checked`).
    pub(super) fn check(&mut self, world: &mut World, id: &SessionId, path: String) {
        if let Some(live) = self.live.get_mut(id) {
            live.opening = true;
        }
        let wait = Wait::Checked { id: id.clone() };
        world.read(
            ReadCall::Print(path),
            machine::Waiting::Sessions(Waiting(wait)),
        );
    }

    /// The file printed again at use: the same lets the queued work go on as it is; another
    /// drops what was kept and closes the session in its harness, so that work reopens it from
    /// the file.
    pub(super) fn checked(&mut self, world: &mut World, id: &SessionId, print: Option<Print>) {
        let now = world.now();
        let Some(seen) = self.seen.get_mut(id) else {
            return self.unhold(world, id);
        };
        if seen.print.is_some() && seen.print == print {
            seen.checked = Some(now);
        } else {
            seen.print = None;
            self.changed_outside(world, id);
        }
        self.unhold(world, id);
    }

    /// The check is over: what waits for the session goes on.
    pub(super) fn unhold(&mut self, world: &mut World, id: &SessionId) {
        if let Some(live) = self.live.get_mut(id) {
            live.opening = false;
        }
        self.pump(world, id);
    }

    /// The session was continued outside: what was kept of it goes, and it is closed in its
    /// harness, which would otherwise go on from what it had in memory.
    fn changed_outside(&mut self, world: &mut World, id: &SessionId) {
        self.streams
            .counted(id, super::stream::Stream::forget_history);
        let Some(live) = self.live.get_mut(id) else {
            return;
        };
        world.log(
            Log::new(Level::Info, "session.changed_outside")
                .with("harness", live.harness.as_str().to_owned()),
        );
        if !live.open || live.busy() || !live.asks.is_empty() {
            return;
        }
        live.open = false;
        let params = json!({ "sessionId": live.harness_session });
        let harness = live.harness.clone();
        let waiting = machine::Waiting::Sessions(Waiting(Wait::Closed {
            from: None,
            id: None,
        }));
        // A harness not running holds nothing open: there is nothing to close.
        let _not_running = world.ask_harness(&harness, "session/close", params, waiting);
    }
}
