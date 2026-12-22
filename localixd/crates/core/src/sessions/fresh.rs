//! What a harness offers is asked again as a person looks at it. A provider adds a model, the
//! person signs in with another account or upgrades the agent, and nothing tells the daemon: only
//! the harness knows, when asked. So it is asked at use, never on a period (E5): when a client
//! refreshes the harnesses (a model picker opened) every one is, and when a client shows a new
//! chat the one it would start in is. One that runs answers in a moment and is asked unless it
//! just was ([`FRESH_MS`]); one that must be started for it, or can only be asked by a trial
//! session, is asked when its last word is older than [`STALE_MS`]. A sign-in is asked after at
//! once. The asking is the learning's (`learning.rs`): two at a time, in the daemon's own folder.
//!
//! Only a fresh answer teaches. A session holds the list of the moment it was made, so where a
//! harness can be asked (`session.options`) what its sessions say of their options is theirs
//! alone; a harness that cannot is still learned from them.
//!
//! When the models a harness offers changed, every client is told (`Event::Offers`): changed since
//! this asking last heard them, not since the daemon learned them, as a spare or another client's
//! chat may have taught the daemon already while a picker drawn before still shows the old. Only the
//! daemon's own asking tells: an answer to a client's `session/options` is for its folder, and
//! telling that would have two clients in two folders ask each other in turn.

use localixd_contracts::ids::HarnessId;
use serde_json::Value;

use super::{Event, Sessions, picker};
use crate::harnesses::Pool;
use crate::{World, machine};

/// How old the word of a harness that runs may be before it is asked again: long enough that a
/// picker opened twice in a row asks once.
pub(crate) const FRESH_MS: u64 = 5_000;

/// How old the word of a harness may be that takes a process or a session of its own to ask.
pub(crate) const STALE_MS: u64 = 10 * 60_000;

/// How old `harness`'s word may be; `starting`: its process is started for the person anyway.
fn may_age(pool: &Pool, harness: &HarnessId, starting: bool) -> u64 {
    let trial = pool.knows(harness) && !pool.advertised(harness, &["session", "options"]);
    if !trial && (starting || pool.ready(harness)) {
        FRESH_MS
    } else {
        STALE_MS
    }
}

impl Sessions {
    /// A person looks at every harness: each whose word is old is asked again.
    pub(super) fn looked(&mut self, world: &mut World) {
        let old: Vec<HarnessId> = (world.pool().entries().iter())
            .filter(|entry| !self.learning.failed(entry))
            .map(|entry| entry.summary.id.clone())
            .filter(|harness| self.is_old(world, harness, false))
            .collect();
        self.learning.wanted.extend(old);
        self.learn_next(world);
    }

    /// A client shows a new chat of `harness`, whose process is starting or cannot be asked in
    /// passing: it was answered with its last word, and is asked again when that is old.
    pub(super) fn drafted(&mut self, world: &mut World, harness: &HarnessId) {
        let failed = (world.pool().entry(harness)).is_none_or(|entry| self.learning.failed(entry));
        if !failed && self.is_old(world, harness, true) {
            self.learning.wanted.insert(harness.clone());
            self.learn_next(world);
        }
    }

    /// `harness` signed in or out: another account may be offered other models.
    pub(super) fn signed(&mut self, world: &mut World, harness: &HarnessId) {
        self.learning.forgive(harness);
        self.learning.wanted.insert(harness.clone());
        self.learn_next(world);
    }

    fn is_old(&self, world: &World, harness: &HarnessId, starting: bool) -> bool {
        let said = self.learning.said.get(harness).copied().unwrap_or(0);
        let age = world.wall_millis().saturating_sub(said);
        age >= may_age(world.pool(), harness, starting)
    }

    /// Learns what a session says of its options, only of a harness that cannot be asked.
    pub(super) fn learn_from_session(
        &mut self,
        world: &mut World,
        harness: &HarnessId,
        options: Option<&Value>,
    ) {
        if !world.pool().advertised(harness, &["session", "options"]) {
            self.learn(world, harness, options);
        }
    }

    /// Learns what the daemon asked of `harness`, and tells when its models are others now.
    pub(super) fn learn_telling(
        &mut self,
        world: &mut World,
        harness: &HarnessId,
        options: Option<&Value>,
    ) {
        self.learn(world, harness, options);
        let known = self.learned.get(harness).map(Vec::as_slice);
        let models = known.and_then(picker::models_of).cloned();
        let before = self.learning.heard.insert(harness.clone(), models.clone());
        if before.flatten() != models {
            world.emit(machine::Event::Sessions(Event::Offers(harness.clone())));
        }
    }
}
