//! The keys of prompts that left their queue, sent or taken out, for a day: a put made again under
//! one (its answer was lost, the daemon restarted in between) adds nothing, so no prompt goes
//! twice, and a remove made again says what became of it. Bounded over every session (S6): past
//! it the oldest is forgotten first.

use std::collections::{BTreeMap, VecDeque};

use localixd_contracts::ext::queue::{PromptKey, QueuedState};
use localixd_contracts::ids::SessionId;
use localixd_contracts::store::SpentKey;

/// How long a key is kept: a client comes back within minutes, a closed laptop within a day.
pub(super) const KEPT_MS: u64 = 24 * 60 * 60 * 1000;

/// The most keys kept over every session.
const MOST: usize = 4096;

type Key = (SessionId, PromptKey);

/// The spent keys of every session.
#[derive(Debug, Default)]
pub(super) struct Spent {
    /// Whether each one's prompt was sent, and until when it is kept.
    by_key: BTreeMap<Key, (bool, u64)>,
    /// The keys as they were spent, the oldest first.
    order: VecDeque<Key>,
}

impl Spent {
    pub(super) fn new(kept: Vec<SpentKey>) -> Self {
        let mut spent = Self::default();
        for each in kept {
            spent.keep((each.session, each.key), each.sent, each.kept_until);
        }
        spent
    }

    fn keep(&mut self, key: Key, sent: bool, until: u64) {
        if self.by_key.insert(key.clone(), (sent, until)).is_none() {
            self.order.push_back(key);
        }
    }

    /// `key`'s prompt left its queue at `now`, a moment on the wall clock.
    pub(super) fn add(&mut self, session: &SessionId, key: &PromptKey, sent: bool, now: u64) {
        self.keep(
            (session.clone(), key.clone()),
            sent,
            now.saturating_add(KEPT_MS),
        );
        while let Some(oldest) = self.order.front() {
            let over = self.order.len() > MOST;
            let old = (self.by_key.get(oldest)).is_none_or(|(_, until)| *until < now);
            if !over && !old {
                break;
            }
            if let Some(oldest) = self.order.pop_front() {
                self.by_key.remove(&oldest);
            }
        }
    }

    /// What became of the prompt `key` named, while it is known.
    pub(super) fn state(&self, session: &SessionId, key: &PromptKey) -> Option<QueuedState> {
        let (sent, _) = self.by_key.get(&(session.clone(), key.clone()))?;
        Some(if *sent {
            QueuedState::Sent
        } else {
            QueuedState::Removed
        })
    }

    /// A session deleted takes its keys with it.
    pub(super) fn forget(&mut self, session: &SessionId) {
        self.by_key.retain(|(of, _), _| of != session);
        self.order.retain(|(of, _)| of != session);
    }
}
