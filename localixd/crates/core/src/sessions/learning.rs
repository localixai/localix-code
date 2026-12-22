//! What each harness offers, learned before any session: once a check of the machine finds a
//! harness that can run here whose options were never learned, or were learned of another version
//! or build of it, or a person looks at a picker (`fresh.rs`), its process is started (`harnesses/warm.rs`) and asked once what a new session would
//! start with, in an empty folder of the daemon's (`Boot::learn_in`): its models, modes and switches, learned
//! for every picker (`picker.rs`), and its commands. One that advertises `session.options` is
//! asked that, and makes no session. Any other is asked by a trial session: a `session/new` there,
//! never indexed or shown, closed once answered (or ended with its process, which learning
//! stopped), since its answer is the only place such a harness says its models.
//!
//! A trial that fails or says no options is kept in the harness's facts with its launch
//! (`unlearned`), so it is not started again for this until its version or command changes; its
//! first session still teaches what it offers. At most [`AT_ONCE`] harnesses are learned together, each within
//! [`LEARN_MS`]; one that does not answer, fails or does not start is tried again only once its
//! version changes. A process learning started is stopped as its learning ends, unless a client
//! warmed it meanwhile (`options_of.rs`), a session of it is open or something else waits on it.
//! Nothing is asked on a period (E5): a check of the machine, a harness ready, an answer and one
//! deadline move it. What is learned reaches every session that may still move to another harness
//! (`config_option_update`), so a client's picker fills in where it is drawn.

use std::collections::{BTreeMap, BTreeSet};
use std::time::Duration;

use localixd_contracts::acp::Error;
use localixd_contracts::frame::AskId;
use localixd_contracts::ids::HarnessId;
use localixd_contracts::store::{HarnessFacts, Launched};
use localixd_contracts::time::Now;
use serde_json::{Value, json};

use super::{Due, Sessions, Wait, Waiting};
use crate::effect::StoreCall;
use crate::{Level, Log, World, machine};

mod known;

use known::{Built, launched};

/// How long one harness may take to start and answer what a session of it would offer.
pub(crate) const LEARN_MS: u64 = 120_000;

/// How many harnesses are learned at once.
pub(crate) const AT_ONCE: usize = 2;

/// A harness being learned: until when, the question in flight, and whether learning started its
/// process (and so stops it).
#[derive(Debug, Clone, Copy)]
struct Asking {
    due: Now,
    ask: Option<AskId>,
    ours: bool,
}

/// The learning of each harness's options before any session.
#[derive(Debug, Default)]
pub(super) struct Learning {
    /// Where a harness is asked; none, nothing is asked before a session.
    folder: Option<String>,
    /// The person's home, where no spare is made.
    home: Option<String>,
    /// The harnesses asked now.
    now: BTreeMap<HarnessId, Asking>,
    /// What each harness was when its options were learned (its facts' `options_at` and
    /// `options_build`).
    at: BTreeMap<HarnessId, Built>,
    /// When each harness last said its options, on the wall clock (its facts' `options_said_ms`).
    pub(super) said: BTreeMap<HarnessId, u64>,
    /// The models the daemon's own asking last heard of each harness, or a client was last told
    /// of at the start: what a change is told against (`fresh.rs`).
    pub(super) heard: BTreeMap<HarnessId, Option<Value>>,
    /// The harnesses to ask again although they are known (`fresh.rs`).
    pub(super) wanted: BTreeSet<HarnessId>,
    /// The launch each harness's trial session failed at (its facts' `unlearned`).
    unlearned: BTreeMap<HarnessId, Launched>,
    /// What each harness was when it was last tried this run.
    tried: BTreeMap<HarnessId, Built>,
}

impl Learning {
    /// Learning knowing what earlier runs learned: the version options were learned at, and the
    /// launch a harness's trial failed at.
    pub(super) fn remembering(facts: &BTreeMap<HarnessId, HarnessFacts>) -> Self {
        let at = facts.iter().filter(|(_, facts)| facts.options.is_some());
        let unlearned = facts
            .iter()
            .filter_map(|(harness, facts)| Some((harness.clone(), facts.unlearned.clone()?)));
        Self {
            at: at
                .map(|(harness, facts)| {
                    let built = Built {
                        version: facts.options_at.clone(),
                        build: facts.options_build.clone(),
                    };
                    (harness.clone(), built)
                })
                .collect(),
            said: (facts.iter())
                .filter_map(|(harness, facts)| Some((harness.clone(), facts.options_said_ms?)))
                .collect(),
            heard: (facts.iter())
                .filter_map(|(harness, facts)| {
                    let options = serde_json::to_value(facts.options.as_ref()?).ok()?;
                    let models = super::picker::models_of(options.as_array()?).cloned();
                    Some((harness.clone(), models))
                })
                .collect(),
            unlearned: unlearned.collect(),
            ..Self::default()
        }
    }
}

/// What `harness` is now, as the pool knows it.
fn found(world: &World, harness: &HarnessId) -> Built {
    (world.pool().entry(harness)).map_or_else(Built::default, Built::of)
}

impl Sessions {
    /// Sessions that learn each harness's options in `folder` before any session (none: never).
    #[must_use]
    pub fn learning_in(mut self, learning: Option<crate::Learning>) -> Self {
        self.learning.home = learning.as_ref().map(|learning| learning.home.clone());
        self.learning.folder = learning.map(|learning| learning.folder);
        self
    }

    /// Whether `cwd` is the person's home, where no spare is made.
    pub(super) fn is_home(&self, cwd: &str) -> bool {
        self.learning.home.as_deref() == Some(cwd)
    }

    /// Whether what a session would offer is asked ahead (`Boot::learn_in`): spares too.
    pub(super) fn learns_ahead(&self) -> bool {
        self.learning.folder.is_some()
    }

    /// Starts learning harnesses, up to [`AT_ONCE`] at a time.
    pub(crate) fn learn_next(&mut self, world: &mut World) {
        while self.learning.folder.is_some() && self.learning.now.len() < AT_ONCE {
            let Some((harness, version)) = self.learning.next(world.pool()) else {
                return;
            };
            self.learning.wanted.remove(&harness);
            self.learning.tried.insert(harness.clone(), version);
            let due = world.now().after(Duration::from_millis(LEARN_MS));
            let ours = world.pool().running(&harness).is_none();
            let asking = Asking {
                due,
                ask: None,
                ours,
            };
            self.learning.now.insert(harness.clone(), asking);
            self.rearm_learning(world);
            world.warm(&harness);
            if world.pool().ready(&harness) {
                self.ask_options(world, &harness);
            } else if world.pool().running(&harness).is_none() {
                self.learned_end(world, &harness);
            }
        }
    }

    /// A client warmed `harness` for a chat to come: a process learning started stays for it.
    pub(super) fn learn_claimed(&mut self, harness: &HarnessId) {
        if let Some(asking) = self.learning.now.get_mut(harness) {
            asking.ours = false;
        }
    }

    /// A harness is ready: asked, when it is learned now.
    pub(super) fn learn_ready(&mut self, world: &mut World, harness: &HarnessId) {
        if self.learning.now.contains_key(harness) {
            self.ask_options(world, harness);
        }
    }

    /// A harness did not start or ended: its learning ends with it.
    pub(super) fn learn_gone(&mut self, world: &mut World, harness: &HarnessId) {
        if self.learning.now.contains_key(harness) {
            self.learned_end(world, harness);
        }
    }

    /// Every harness learned now past its [`LEARN_MS`] ends, unlearned.
    pub(super) fn learn_due(&mut self, world: &mut World) {
        let now = world.now();
        let late: Vec<HarnessId> = (self.learning.now.iter())
            .filter(|(_, asking)| asking.due <= now)
            .map(|(harness, _)| harness.clone())
            .collect();
        for harness in late {
            let said = Log::new(Level::Warn, "harness.not_learned");
            world.log(said.with("harness", harness.as_str()));
            self.learned_end(world, &harness);
        }
        self.rearm_learning(world);
    }

    /// The one deadline: the soonest of the harnesses learned now.
    fn rearm_learning(&self, world: &mut World) {
        let due = machine::Due::Sessions(Due::Learn);
        match self.learning.now.values().map(|asking| asking.due).min() {
            Some(at) => world.arm(at, due),
            None => {
                world.disarm(&due);
            }
        }
    }

    /// Asks `harness` what a new session in the folder would offer: `session/options` when it can
    /// say, else a trial `session/new`.
    fn ask_options(&mut self, world: &mut World, harness: &HarnessId) {
        let Some(folder) = self.learning.folder.clone() else {
            return;
        };
        let trial = !world.pool().advertised(harness, &["session", "options"]);
        let (method, params) = if trial {
            let said = Log::new(Level::Info, "harness.learned_by_trial");
            world.log(said.with("harness", harness.as_str()));
            ("session/new", json!({ "cwd": folder, "mcpServers": [] }))
        } else {
            ("session/options", json!({ "cwd": folder }))
        };
        let waiting = Wait::Learned {
            harness: harness.clone(),
            trial,
        };
        let waiting = machine::Waiting::Sessions(Waiting(waiting));
        match world.ask_harness(harness, method, params, waiting) {
            Ok(ask) => {
                if let Some(asking) = self.learning.now.get_mut(harness) {
                    asking.ask = Some(ask);
                }
            }
            Err(_) => self.learned_end(world, harness),
        }
    }

    /// `harness`'s trial taught nothing at its launch now: kept, here and in its facts.
    fn unlearned(&mut self, world: &mut World, harness: &HarnessId) {
        let Some(launch) = world.pool().entry(harness).map(launched) else {
            return;
        };
        self.learning
            .unlearned
            .insert(harness.clone(), launch.clone());
        let change = HarnessFacts {
            unlearned: Some(launch),
            ..HarnessFacts::default()
        };
        let call = StoreCall::SaveFacts {
            harness: harness.clone(),
            change: Box::new(change),
        };
        world.store(call, machine::Waiting::Sessions(Waiting(Wait::Written)));
    }

    /// `harness` answered what a new session would offer: learned, every session that may still
    /// move told, and its learning ended; a trial's session closed when its process stays.
    pub(super) fn learned(
        &mut self,
        world: &mut World,
        (harness, trial): (&HarnessId, bool),
        answer: Result<Value, Error>,
    ) {
        let learning = self.learning.now.contains_key(harness);
        let taught = (answer.as_ref().ok())
            .and_then(|answer| answer.get("configOptions"))
            .and_then(Value::as_array)
            .is_some_and(|options| !options.is_empty());
        if trial && learning && !taught {
            self.unlearned(world, harness);
        }
        let made = (answer.as_ref().ok().filter(|_| trial))
            .and_then(|answer| answer.get("sessionId").cloned());
        match answer {
            Ok(answer) => {
                self.learn_telling(world, harness, answer.get("configOptions"));
                if let Some(folder) = self.learning.folder.clone() {
                    let commands = answer.get("availableCommands");
                    self.learn_commands(world, (harness, &folder), commands);
                }
                let said = Log::new(Level::Info, "harness.learned");
                world.log(said.with("harness", harness.as_str()));
                for id in self.live.switchable_besides(harness) {
                    self.tell_options(world, &id, None);
                }
            }
            // A question its learning already gave up on fails as its process is stopped.
            Err(_) if !self.learning.now.contains_key(harness) => {}
            Err(error) => world.log(
                Log::new(Level::Warn, "harness.not_learned")
                    .with("harness", harness.as_str())
                    .with("code", i32::from(error.code)),
            ),
        }
        if self.learning.now.contains_key(harness) {
            self.learned_end(world, harness);
        }
        if let Some(session) = made {
            super::spare::close(world, harness, &session);
        }
    }

    /// `harness`'s learning is done, learned or not: tried at the version it has now (which its
    /// start may have told), its process stopped when learning alone started and uses it, and
    /// the next harness learned.
    fn learned_end(&mut self, world: &mut World, harness: &HarnessId) {
        let Some(asking) = self.learning.now.remove(harness) else {
            return;
        };
        self.rearm_learning(world);
        (self.learning.tried).insert(harness.clone(), found(world, harness));
        let used = !self.live.in_harness(harness).is_empty()
            || self.spares.holds(harness)
            || world.asked_besides(harness, asking.ask);
        if asking.ours && !used && world.pool().running(harness).is_some() {
            let said = Log::new(Level::Info, "harness.learned_stopped");
            world.log(said.with("harness", harness.as_str()));
            world.stop(harness);
        }
        self.learn_next(world);
    }

    /// Options learned of `harness` now: of the build that answered, which is an older one while
    /// a process of it still works.
    pub(super) fn learned_at(&mut self, world: &World, harness: &HarnessId) -> Built {
        let built = Built {
            build: world.pool().build_of(harness),
            ..found(world, harness)
        };
        self.learning.at.insert(harness.clone(), built.clone());
        (self.learning.said).insert(harness.clone(), world.wall_millis());
        built
    }
}
