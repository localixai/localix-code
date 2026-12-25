//! One session's queue as a state machine, and the one place its races are decided (P3, V1).
//!
//! What is here is what the store kept: a client's call changes nothing until the store has kept
//! it, one write at a time, and what comes meanwhile waits in order ([`Line::steps`]), so every
//! call is decided on the queue as it is, never on one a write still in flight changes. What
//! happened is another matter: the agent took a prompt, a turn ended, a person stopped it, a device
//! was revoked. That counts at once, and the store is told after.
//!
//! A prompt goes in three steps: it is marked in the store as on its way ([`Going::Armed`]), then,
//! if nothing came in between, handed to the sessions ([`Going::Handed`]), and leaves the queue once
//! the agent has it. A daemon that stops in between finds the mark, does not know whether the agent
//! has the prompt, and says so (`unsure`): such a prompt goes again only by a person's word, so none
//! is lost and none goes twice unseen.

use std::collections::{BTreeMap, VecDeque};

use localixd_contracts::acp::Error;
use localixd_contracts::ext::queue::{
    PromptKey, Queue, QueueError, QueueHeld, QueueHeldReason, QueuedState,
};
use localixd_contracts::meta::TurnStop;
use localixd_contracts::wire::{Count, SafeInt};

use super::item::Item;
use super::step::{Step, Then};

/// The prompt on its way to the agent.
#[derive(Debug, Clone, PartialEq)]
pub(super) enum Going {
    /// Marked in the store, with nobody else yet: it can still be taken back.
    Armed(Item),
    /// With the sessions, which say what became of it.
    Handed(Item),
}

impl Going {
    pub(super) const fn item(&self) -> &Item {
        match self {
            Self::Armed(item) | Self::Handed(item) => item,
        }
    }

    pub(super) const fn item_mut(&mut self) -> &mut Item {
        match self {
            Self::Armed(item) | Self::Handed(item) => item,
        }
    }
}

/// What the end of the turn that runs is to mean for the queue; the last word counts.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) enum Stopping {
    /// Nobody asked it to stop.
    #[default]
    No,
    /// A person stopped it: the queue stands after it, however it ends.
    Stand,
    /// It was stopped for a prompt of the queue, or the person let the queue go on since.
    GoOn,
}

/// A write on its way to the store, and what it means once kept.
#[derive(Debug, PartialEq)]
pub(super) struct Writing {
    /// Its number, so the answer of a write of a line since dropped is none of this one's.
    pub(super) number: u64,
    pub(super) then: Then,
}

/// What a line does next once nothing waits before it.
#[derive(Debug, PartialEq)]
pub(super) enum Next {
    /// The prompt marked goes to the agent.
    Hand,
    /// Its first prompt is marked as on its way: written, then armed.
    Arm(PromptKey),
    /// Nothing.
    Rest,
}

/// One session's queue.
#[derive(Debug, Default)]
pub(super) struct Line {
    /// Whether the store is known to have the session.
    pub(super) known: bool,
    /// The prompts that wait, by their place.
    pub(super) items: BTreeMap<i64, Item>,
    pub(super) going: Option<Going>,
    pub(super) held: Option<QueueHeld>,
    pub(super) stopping: Stopping,
    /// A count of the times something made it stand, or was asked to ([`Queue::stands`]): a word to
    /// go on that was said before the last of them, and waited for its write or came again, is no
    /// answer to it. It starts past every count the session's queue had before ([`Self::new`]).
    pub(super) stands: u64,
    /// `now` was asked: a turn that runs is stopped for it, when its device may (true).
    pub(super) rush: Option<bool>,
    pub(super) writing: Option<Writing>,
    /// What waits for the write in flight, oldest first.
    pub(super) steps: VecDeque<Step>,
    /// Whether its watchers were not told how it stands yet.
    pub(super) changed: bool,
    /// Whether what they were told last had a prompt in it.
    pub(super) shown: bool,
}

impl Line {
    /// One with nothing in it, its count of stands from `stands` on.
    pub(super) fn new(stands: u64) -> Self {
        Self {
            stands,
            ..Self::default()
        }
    }

    /// As the store kept it when the daemon last stopped: it stands until a person says otherwise.
    pub(super) fn restarted(stands: u64) -> Self {
        Self {
            known: true,
            held: Some(held(QueueHeldReason::Restarted, None)),
            changed: true,
            ..Self::new(stands)
        }
    }

    /// Whether nothing is left to remember of it.
    pub(super) fn idle(&self) -> bool {
        self.items.is_empty()
            && self.going.is_none()
            && self.writing.is_none()
            && self.steps.is_empty()
            && self.stopping == Stopping::No
    }

    /// Whether a prompt is on its way, or a write is, after which one may be: a daemon that is to
    /// end waits for its word.
    pub(super) const fn sending(&self) -> bool {
        self.going.is_some() || self.writing.is_some()
    }

    /// Whether it stands, or will once the turn a person stopped has ended.
    pub(super) fn stops(&self) -> bool {
        self.held.is_some() || self.stopping == Stopping::Stand
    }

    /// The prompts as they stand, the one on its way first.
    pub(super) fn all(&self) -> impl Iterator<Item = &Item> {
        let going = self.going.as_ref().map(Going::item);
        going.into_iter().chain(self.items.values())
    }

    /// The queue as its watchers are to be told it, when it is another than they were told.
    pub(super) fn news(&mut self) -> Option<Queue> {
        if !std::mem::take(&mut self.changed) {
            return None;
        }
        let going = (self.going.as_ref()).map(|going| going.item().told(QueuedState::Sending));
        let waiting = self.items.values().map(|item| item.told(item.state()));
        let prompts: Vec<_> = going.into_iter().chain(waiting).collect();
        let some = !prompts.is_empty();
        let before = std::mem::replace(&mut self.shown, some);
        (some || before).then(|| Queue {
            held: self.held.clone().filter(|_| some),
            stands: Count::capped(self.stands),
            prompts,
        })
    }

    /// Whether nothing is in it, a put still being kept included.
    fn bare(&self) -> bool {
        let writing = self.writing.as_ref().is_some_and(|w| w.then.puts());
        self.items.is_empty()
            && self.going.is_none()
            && !writing
            && !self.steps.iter().any(Step::puts)
    }

    /// Where the prompt `key` stands in it, if it does.
    pub(super) fn state(&self, key: &PromptKey) -> Option<QueuedState> {
        if (self.going.as_ref()).is_some_and(|going| going.item().key == *key) {
            return Some(QueuedState::Sending);
        }
        self.waiting(key).map(Item::state)
    }

    /// The prompt `key` while it waits.
    pub(super) fn waiting(&self, key: &PromptKey) -> Option<&Item> {
        self.items.values().find(|item| item.key == *key)
    }

    /// The prompt `key` while it can be taken back: it waits, or is only marked.
    pub(super) fn takeable(&self, key: &PromptKey) -> Option<&Item> {
        match &self.going {
            Some(Going::Armed(item)) if item.key == *key => Some(item),
            _ => self.waiting(key),
        }
    }

    /// Takes the prompt `key` out, when it waits or is only marked.
    pub(super) fn take(&mut self, key: &PromptKey) -> Option<Item> {
        self.changed = true;
        if matches!(&self.going, Some(Going::Armed(item)) if item.key == *key) {
            return self.going.take().map(|going| going.item().clone());
        }
        let place = self.waiting(key)?.place;
        self.items.remove(&place)
    }

    /// A place before every other's, or after.
    pub(super) fn end(&self, first: bool) -> i64 {
        let places = self.all().map(|item| item.place);
        if first {
            places.min().map_or(0, |least| least.saturating_sub(1))
        } else {
            places.max().map_or(0, |most| most.saturating_add(1))
        }
    }

    /// A queue with nothing in it does not stand.
    pub(super) fn settled(&mut self) {
        if self.bare() {
            self.held = None;
        }
    }

    /// Something new makes the queue stand: a word to go on said before it does not count.
    pub(super) fn trouble(&mut self, reason: QueueHeldReason, error: Option<&Error>) {
        self.stands = self.stands.wrapping_add(1);
        self.stand(reason, error);
    }

    /// The queue stands from now on, when anything is in it.
    fn stand(&mut self, reason: QueueHeldReason, error: Option<&Error>) {
        if self.bare() {
            return;
        }
        self.held = Some(held(reason, error));
        self.changed = true;
    }

    /// A person lets it go on, as they said when it had been made to stand `stands` times: the end
    /// of a turn they stopped before that holds it no more. False when something made it stand since.
    pub(super) fn go_on(&mut self, stands: u64) -> bool {
        if stands != self.stands {
            return false;
        }
        self.held = None;
        self.changed = true;
        if self.stopping == Stopping::Stand {
            self.stopping = Stopping::GoOn;
        }
        true
    }

    /// What it does next, `running` while a turn of the session does, `leaving` while the daemon
    /// takes no new one (it stops, or a person asked it to restart).
    pub(super) fn next(&mut self, running: bool, leaving: bool) -> Next {
        // With nothing left to stop, a stop is over: what it asked for counts now.
        let over = !running && !matches!(self.going, Some(Going::Handed(_)));
        if over && std::mem::take(&mut self.stopping) == Stopping::Stand {
            self.stand(QueueHeldReason::Cancelled, None);
        }
        let free = !running && !leaving && self.held.is_none();
        match self.going.take() {
            Some(Going::Handed(item)) => {
                self.going = Some(Going::Handed(item));
                Next::Rest
            }
            Some(Going::Armed(item)) if free => {
                self.going = Some(Going::Handed(item));
                Next::Hand
            }
            // Something came between the mark and the agent: it waits in its place again.
            Some(Going::Armed(item)) => {
                self.back(item);
                Next::Rest
            }
            None if !free => Next::Rest,
            None => match self.items.values().next() {
                Some(first) if first.unsure => {
                    self.trouble(QueueHeldReason::Restarted, None);
                    Next::Rest
                }
                Some(first) => Next::Arm(first.key.clone()),
                None => Next::Rest,
            },
        }
    }

    /// `item` waits in its place again, and the store is told it is not on its way.
    pub(super) fn back(&mut self, item: Item) {
        self.steps.push_back(Step::Waits(item.key.clone()));
        self.items.insert(item.place, item);
        self.changed = true;
    }

    /// The prompt handed over, when it is `key`.
    fn handed(&mut self, key: &str) -> Option<Item> {
        match self.going.take() {
            Some(Going::Handed(item)) if item.key.as_str() == key => Some(item),
            other => {
                self.going = other;
                None
            }
        }
    }

    /// The agent has the prompt `key`, or its device may send it no more: it leaves the queue.
    pub(super) fn left(&mut self, key: &str, sent: bool) -> Option<Item> {
        let item = self.handed(key)?;
        self.steps
            .push_back(Step::Gone(vec![(item.key.clone(), sent)]));
        self.changed = true;
        self.settled();
        Some(item)
    }

    /// The agent did not take the prompt `key`: it waits in its place again and the queue stands,
    /// unless it was stopped for another of the queue. `sure` is that the agent does not have it.
    pub(super) fn refused(&mut self, key: &str, error: &Error, sure: bool) {
        let Some(mut item) = self.handed(key) else {
            return;
        };
        item.unsure = !sure;
        self.back(item);
        match std::mem::take(&mut self.stopping) {
            Stopping::Stand if sure => self.stand(QueueHeldReason::Cancelled, None),
            Stopping::Stand => self.trouble(QueueHeldReason::Cancelled, None),
            Stopping::GoOn if sure => {}
            // One the agent may have is news of its own: no word said before it is about that.
            Stopping::GoOn | Stopping::No => self.trouble(QueueHeldReason::Error, Some(error)),
        }
    }

    /// The prompt `key` was stopped before the agent had it.
    pub(super) fn halted(&mut self, key: &str) {
        let Some(item) = self.handed(key) else {
            return;
        };
        self.back(item);
        if std::mem::take(&mut self.stopping) != Stopping::GoOn {
            self.stand(QueueHeldReason::Cancelled, None);
        }
    }

    /// A turn of the session ended.
    pub(super) fn ended(&mut self, stop: Option<TurnStop>) {
        match (std::mem::take(&mut self.stopping), stop) {
            (Stopping::Stand, _) => self.stand(QueueHeldReason::Cancelled, None),
            (Stopping::No, Some(TurnStop::Cancelled)) => {
                self.trouble(QueueHeldReason::Cancelled, None);
            }
            (Stopping::No, Some(TurnStop::Error)) => self.trouble(QueueHeldReason::Error, None),
            (Stopping::No | Stopping::GoOn, _) => {}
        }
    }

    /// A person stopped the session: the turn that runs, or the prompt on its way. With neither,
    /// what waits stands at once ([`Line::next`]).
    pub(super) fn stopped(&mut self) {
        self.rush = None;
        self.stands = self.stands.wrapping_add(1);
        self.stopping = Stopping::Stand;
        // A watcher names the count it was told last.
        self.changed |= !self.bare();
    }
}

/// Why a queue stands, as a client is told it.
fn held(reason: QueueHeldReason, error: Option<&Error>) -> QueueHeld {
    let error = error.map(|error| QueueError {
        code: SafeInt::from(i32::from(error.code)),
        message: error.message.clone(),
        data: error.data.clone(),
    });
    QueueHeld {
        reason: reason.into(),
        error,
    }
}
