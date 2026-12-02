//! The permissions a coding agent in one of the window's terminals asks the person for (Claude
//! Code's `PermissionRequest` hook, through `llxcode hook permission`), held while the agent's
//! own dialog is open in that terminal. Each waits for the person's answer from the Event
//! Center, and is let go of, undecided, as soon as it is settled another way: the program in the
//! terminal no longer waits (its OSC 7501 records leave `blocked` after it was seen there), the
//! terminal ends or closes, or the connection that asked drops. Undecided is never a no: the hook
//! then says nothing, and the terminal's dialog decides. Several wait in one terminal side by
//! side (agents of one session asking at once), each by its own number, so a click answers the
//! one the person saw. All of it follows events; nothing waits on a timer.
//!
//! The one who asked waits on a channel. Its sender is taken out under the lock and used after
//! it is let go; a request let go of is its sender dropped, which the waiter hears as undecided.

use std::collections::HashSet;
use std::sync::Mutex;
use std::sync::mpsc::{Receiver, SyncSender, sync_channel};

use serde_json::Value;

use super::Desk;
use crate::feed::{Entity, Op};
use crate::terminal::Doing;

/// What the person chose.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Choice {
    /// This once.
    Allow,
    /// This, and from now on what the rule the agent offered covers.
    Always,
    Deny,
}

impl Choice {
    /// Its name on the wire (`permission/ask`): `allow`, `always`, `deny`.
    pub fn name(self) -> &'static str {
        match self {
            Choice::Allow => "allow",
            Choice::Always => "always",
            Choice::Deny => "deny",
        }
    }
}

/// A permission asked.
pub struct Permission {
    /// The terminal the agent runs in (`t3`).
    pub pane: String,
    /// The tool, as the agent names it (`Bash`).
    pub tool: String,
    /// The tool's input, as the agent gives it: what the person is shown is read from it.
    pub input: Value,
    /// The agent offers a rule that would allow this from now on: the person may choose Always.
    pub always: bool,
    /// The connection it came on.
    pub by: u64,
    /// The process that asked, as the connection's peer is known: it must run in `pane`, so
    /// nothing outside a terminal holds a question in it.
    pub from: Option<libc::pid_t>,
}

/// A permission waiting, as the Event Center shows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Waiting {
    pub(super) n: u64,
    pub(super) pane: String,
    pub(super) words: String,
    pub(super) always: bool,
}

/// A permission held, with the one who waits for it.
struct Held {
    shown: Waiting,
    by: u64,
    /// Its program was seen waiting for the person since it was asked: once it is not, the
    /// question is past.
    blocked: bool,
    reply: SyncSender<Choice>,
}

#[derive(Default)]
struct Inner {
    last: u64,
    held: Vec<Held>,
    /// Terminals the person answered in from the center whose program has not gone on yet:
    /// their program's own waiting line stays out meanwhile, so the answer leaves no line back.
    answered: HashSet<String>,
}

/// The permissions held, in the order they were asked.
#[derive(Default)]
pub(super) struct Permits {
    inner: Mutex<Inner>,
}

impl Permits {
    /// `permission` held: its number, and where its answer comes.
    pub(super) fn ask(&self, permission: &Permission) -> (u64, Receiver<Choice>) {
        let (reply, answer) = sync_channel(1);
        let mut inner = crate::lock(&self.inner);
        inner.last += 1;
        let n = inner.last;
        inner.held.push(Held {
            shown: Waiting {
                n,
                pane: permission.pane.clone(),
                words: words(&permission.tool, &permission.input),
                always: permission.always,
            },
            by: permission.by,
            blocked: false,
            reply,
        });
        (n, answer)
    }

    /// The person chose `choice` for permission `n`: whether it was still held.
    pub(super) fn answer(&self, n: u64, choice: Choice) -> bool {
        let held = {
            let mut inner = crate::lock(&self.inner);
            let Some(at) = inner.held.iter().position(|held| held.shown.n == n) else {
                return false;
            };
            let held = inner.held.remove(at);
            // The program goes on from this answer: that says nothing of the others asked in
            // its terminal, which are past only once it is seen waiting again and goes on.
            (inner.held.iter_mut())
                .filter(|other| other.shown.pane == held.shown.pane)
                .for_each(|other| other.blocked = false);
            inner.answered.insert(held.shown.pane.clone());
            held
        };
        // Its waiter may be gone already: then nobody needs the answer.
        let _ = held.reply.send(choice);
        true
    }

    /// The program in terminal `pane` waits for the person now (`blocked`), or does not: the
    /// panes whose permissions were let go of (this one, when it went on from waiting).
    pub(super) fn status(&self, pane: &str, blocked: bool) -> Vec<String> {
        if blocked {
            let mut inner = crate::lock(&self.inner);
            (inner.held.iter_mut())
                .filter(|held| held.shown.pane == pane)
                .for_each(|held| held.blocked = true);
            return vec![];
        }
        crate::lock(&self.inner).answered.remove(pane);
        self.let_go(|held| held.shown.pane == pane && held.blocked)
    }

    /// Terminal `pane` ended or closed.
    pub(super) fn pane_gone(&self, pane: &str) -> Vec<String> {
        crate::lock(&self.inner).answered.remove(pane);
        self.let_go(|held| held.shown.pane == pane)
    }

    /// Connection `by` dropped: the one who asked on it waits no more.
    pub(super) fn connection_gone(&self, by: u64) -> Vec<String> {
        self.let_go(|held| held.by == by)
    }

    /// What waits for the person, oldest first.
    pub(super) fn waiting(&self) -> Vec<Waiting> {
        let inner = crate::lock(&self.inner);
        inner.held.iter().map(|held| held.shown.clone()).collect()
    }

    /// The terminals whose program's own line for its permission stays out: one is held there,
    /// or the person answered one there and the program has not gone on yet.
    pub(super) fn covered(&self) -> HashSet<String> {
        let inner = crate::lock(&self.inner);
        let held = inner.held.iter().map(|held| held.shown.pane.clone());
        held.chain(inner.answered.iter().cloned()).collect()
    }

    /// The permissions `which` picks let go of, undecided: the panes they were held in.
    fn let_go(&self, which: impl Fn(&Held) -> bool) -> Vec<String> {
        let gone: Vec<Held> = {
            let mut inner = crate::lock(&self.inner);
            let (gone, kept) = std::mem::take(&mut inner.held).into_iter().partition(which);
            inner.held = kept;
            gone
        };
        let mut panes: Vec<String> = gone.iter().map(|held| held.shown.pane.clone()).collect();
        panes.sort();
        panes.dedup();
        // Each sender dropped here, with the lock let go: its waiter hears it is undecided.
        drop(gone);
        panes
    }
}

/// The longest line the person reads of a permission, in characters.
const WORDS_MOST: usize = 200;

/// What the person reads of a permission, as the agent's own dialog says it: `approve Bash: Run
/// the tests · npm test`. What the tool would run is there with what the agent says it is for, so
/// the person never approves a description alone; one line, plain, at most `WORDS_MOST`.
pub(super) fn words(tool: &str, input: &Value) -> String {
    let said = |name: &&str| {
        (input.get(*name).and_then(Value::as_str))
            .map(crate::terminal::plain_words)
            .filter(|said| !said.is_empty())
    };
    let mut what: Vec<String> = ["description", "command"].iter().filter_map(said).collect();
    if what.is_empty() {
        what.extend(
            ["file_path", "url", "path", "pattern"]
                .iter()
                .find_map(said),
        );
    }
    let tool = crate::terminal::plain_words(tool);
    let line = match what.as_slice() {
        [] => format!("approve {tool}"),
        what => format!("approve {tool}: {}", what.join(" · ")),
    };
    if line.chars().count() <= WORDS_MOST {
        return line;
    }
    let mut short: String = line.chars().take(WORDS_MOST - 1).collect();
    short.push('…');
    short
}

impl Desk {
    /// `permission` held for the person, its answer to come on the receiver (a disconnect is
    /// undecided); none when its pane is no open terminal of the window, which nobody could
    /// answer it in, or the process that asked runs in no terminal or another one than it names.
    pub fn ask_permission(&self, permission: &Permission) -> Option<Receiver<Choice>> {
        let id = terminal_id(&permission.pane)?;
        let own = permission.from.and_then(|pid| self.pane_of(pid));
        if own.as_deref() != Some(permission.pane.as_str()) {
            return None;
        }
        let session = crate::lock(&self.sessions).get(&id).cloned()?;
        crate::lock(&self.registry).owner_named(&permission.pane)?;
        if session.ended() {
            return None;
        }
        let (_, answer) = self.permits.ask(permission);
        // Held first, then its program read: a change between the two is heard by `on_status`.
        self.permit_status(id, &session);
        self.feed.record(&Entity::Terminal { id }, Op::Upserted);
        Some(answer)
    }

    /// Connection `by` dropped: what it asked waits no more.
    pub fn connection_gone(&self, by: u64) {
        let gone = self.permits.connection_gone(by);
        self.permits_told(&gone);
    }

    /// What the program in terminal `id` says now, for the permissions held there.
    pub(super) fn permit_status(&self, id: u32, session: &crate::terminal::Session) {
        let blocked =
            (session.most_urgent_status()).is_some_and(|said| said.state == Doing::Blocked);
        let gone = self.permits.status(&format!("t{id}"), blocked);
        self.permits_told(&gone);
    }

    /// Terminal `pane` ended or closed: what was asked in it waits no more.
    pub(super) fn permits_gone(&self, pane: &str) {
        let gone = self.permits.pane_gone(pane);
        self.permits_told(&gone);
    }

    /// The Event Center told that the permissions of `panes` changed.
    fn permits_told(&self, panes: &[String]) {
        for id in panes.iter().filter_map(|pane| terminal_id(pane)) {
            self.feed.record(&Entity::Terminal { id }, Op::Upserted);
        }
    }
}

/// The number of a terminal's key: `t3` is 3.
fn terminal_id(pane: &str) -> Option<u32> {
    pane.strip_prefix('t')?.parse().ok()
}

#[cfg(test)]
#[path = "permits_tests.rs"]
mod tests;
