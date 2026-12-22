//! A log as a device keeps it: its entries in order and the state they give. It grows only by
//! continuations: an entry after the head, or a relay's answer whose entries chain onto it. A
//! shorter history, another history at the same place or another log is a conflict, kept for a
//! person to settle (`localixd devices trust-reset`), never taken.

use localixd_e2e::Fingerprint;

use crate::entry::{Body, Entry, Unsigned};
use crate::ids::{Hash, KeyId, LogId};
use crate::state::{Refused, State};

/// Where a log stands: its id, its last place and its head. What the relay's `{"log": …}` frame
/// and the IK handshake's payload carry.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Head {
    /// The log's id; `None` for a log with no entry yet.
    pub log: Option<LogId>,
    /// The last entry's place; 0 for none.
    pub seq: u64,
    /// The last entry's hash; zeros for none.
    pub head: Hash,
}

/// Why a log refused what it was given.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Conflict {
    /// It was given a shorter history than it holds: a rollback.
    #[error("a shorter log than ours")]
    Shorter,
    /// Another log for the same account.
    #[error("another log")]
    OtherLog,
    /// Another history at a place it already holds.
    #[error("another history")]
    Forked,
    /// An entry that breaks a rule.
    #[error("an entry refused: {0}")]
    Refused(#[from] Refused),
}

/// How a peer's head compares with ours.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Standing {
    /// The same log at the same place.
    Same,
    /// The peer is further on: we catch up from the relay.
    Behind,
    /// We are further on, and the peer's head is in our history.
    Ahead,
    /// The peer's head is not in our history, or the logs differ: someone was shown another log.
    Split,
}

/// A device's copy of its account's log.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Log {
    entries: Vec<Entry>,
    state: Option<State>,
}

impl Log {
    /// The log of `entries`, read back from storage.
    ///
    /// # Errors
    /// [`Conflict::Refused`] when an entry does not follow the ones before it.
    pub fn of(entries: Vec<Entry>) -> Result<Self, Conflict> {
        let mut log = Self::default();
        for entry in entries {
            log.append(entry)?;
        }
        Ok(log)
    }

    /// The state after the last entry; `None` while the log is empty.
    #[must_use]
    pub const fn state(&self) -> Option<&State> {
        self.state.as_ref()
    }

    /// The entries in order.
    #[must_use]
    pub fn entries(&self) -> &[Entry] {
        &self.entries
    }

    /// Where the log stands.
    #[must_use]
    pub fn head(&self) -> Head {
        Head {
            log: self.state.as_ref().map(State::log),
            seq: self.seq(),
            head: self.state.as_ref().map_or(Hash::ZERO, State::head),
        }
    }

    /// The last entry's place; 0 while empty.
    #[must_use]
    pub fn seq(&self) -> u64 {
        self.state.as_ref().map_or(0, State::seq)
    }

    /// The hash of the entry at `seq`, if the log holds it.
    #[must_use]
    pub fn hash_at(&self, seq: u64) -> Option<Hash> {
        let at = usize::try_from(seq.checked_sub(1)?).ok()?;
        self.entries.get(at).map(Entry::hash)
    }

    /// Whether an entry of the log has the hash `hash`: the log then holds the whole history that
    /// ends in it, as each entry names the one before.
    #[must_use]
    pub fn holds(&self, hash: &Hash) -> bool {
        self.entries.iter().any(|entry| entry.hash() == *hash)
    }

    /// The entry after the head, to be signed by `signer`; `None` while the log is empty (its
    /// first entry is a [`genesis`](Self::genesis)).
    #[must_use]
    pub fn next(&self, signer: KeyId, body: Body) -> Option<Unsigned> {
        let state = self.state.as_ref()?;
        Some(Unsigned {
            log: state.log(),
            seq: state.seq().saturating_add(1),
            prev: state.head(),
            signer,
            body,
        })
    }

    /// The genesis of a new log `log` whose first device is `record`.
    #[must_use]
    pub fn genesis(log: LogId, record: crate::record::DeviceRecord) -> Unsigned {
        Unsigned {
            log,
            seq: 1,
            prev: Hash::ZERO,
            signer: record.id(),
            body: Body::Genesis(record),
        }
    }

    /// Adds the entry after the head.
    ///
    /// # Errors
    /// [`Conflict::Refused`] when the rules refuse it; the log is unchanged then.
    pub fn append(&mut self, entry: Entry) -> Result<(), Conflict> {
        let state = State::apply(self.state.as_ref(), &entry)?;
        self.entries.push(entry);
        self.state = Some(state);
        Ok(())
    }

    /// Takes a relay's answer: its head and the entries after a place this log holds. Entries
    /// the log already holds must be the same ones; the rest must follow in order.
    ///
    /// # Errors
    /// [`Conflict`] when the answer is not a continuation of this log; the log is unchanged then.
    pub fn sync(&mut self, said: Head, entries: Vec<Entry>) -> Result<usize, Conflict> {
        if said.seq < self.seq() {
            return Err(Conflict::Shorter);
        }
        if let (Some(ours), Some(theirs)) = (self.state.as_ref().map(State::log), said.log)
            && ours != theirs
        {
            return Err(Conflict::OtherLog);
        }
        let mut next = self.clone();
        let mut grew = 0;
        for entry in entries {
            match next.hash_at(entry.seq()) {
                Some(hash) if hash == entry.hash() => {}
                Some(_) => return Err(Conflict::Forked),
                None => {
                    next.append(entry)?;
                    grew += 1;
                }
            }
        }
        if next.seq() > said.seq {
            return Err(Conflict::Forked);
        }
        if let (Some(ours), Some(theirs)) = (next.head().log, said.log)
            && ours != theirs
        {
            return Err(Conflict::OtherLog);
        }
        if next.seq() > 0 && said.log.is_none() {
            return Err(Conflict::OtherLog);
        }
        if next.seq() == said.seq && next.head().head != said.head {
            return Err(Conflict::Forked);
        }
        *self = next;
        Ok(grew)
    }

    /// How `peer`'s head compares with this log.
    #[must_use]
    pub fn standing(&self, peer: &Head) -> Standing {
        let ours = self.head();
        match (ours.log, peer.log) {
            (Some(a), Some(b)) if a != b => return Standing::Split,
            (None, Some(_)) => return Standing::Behind,
            (_, None) if ours.seq > 0 => return Standing::Ahead,
            _ => {}
        }
        if peer.seq > ours.seq {
            return Standing::Behind;
        }
        match self.hash_at(peer.seq) {
            Some(hash) if hash == peer.head => {
                if peer.seq == ours.seq {
                    Standing::Same
                } else {
                    Standing::Ahead
                }
            }
            None if peer.seq == 0 && ours.seq == 0 => Standing::Same,
            Some(_) | None => Standing::Split,
        }
    }

    /// The log's fingerprint: 16 Crockford characters over its id and head, what two devices'
    /// people compare to know they see one log (`localixd devices`).
    #[must_use]
    pub fn fingerprint(&self) -> Option<Fingerprint> {
        let state = self.state.as_ref()?;
        let mut bytes = state.log().as_bytes().to_vec();
        bytes.extend_from_slice(state.head().as_bytes());
        Some(Fingerprint::of_bytes(&bytes))
    }
}
