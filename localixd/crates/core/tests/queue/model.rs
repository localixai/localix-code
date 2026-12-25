//! What a run of the queue is held to (`props.rs`): what came at it, what the agent was given and
//! the daemon answered, and what a person may count on from that.

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::frame::ReqId;
use localixd_core::Input;
use proptest::prelude::*;
use serde_json::{Value, json};

use crate::kit::{Chat, idle, keys};
use crate::props::Op;
use crate::rig::Asked;

/// What the agent knows of one key.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Given {
    /// It has it, or was given it and did not answer yet.
    Has,
    /// It, or the daemon, ended before it answered: nobody knows.
    Unsure,
    /// It refused it, or a person said to send it again.
    Not,
}

pub(crate) struct Run {
    chat: Chat,
    made: usize,
    /// The puts not answered yet, with the key each takes the place of.
    puts: BTreeMap<ReqId, (String, Option<String>)>,
    removes: BTreeMap<ReqId, String>,
    /// The keys the daemon said it has.
    promised: BTreeSet<String>,
    /// The keys it said were taken out, or replaced.
    gone: BTreeSet<String>,
    given: BTreeMap<String, Given>,
    taken: BTreeSet<String>,
    /// What the agent was given and did not answer.
    open: Vec<Asked>,
    /// The agent's turn runs.
    turn: bool,
    /// A person stopped it, and said nothing since.
    stopped: bool,
    /// The turn that stop was of has ended: it holds only what waits.
    over: bool,
    /// The last word to go on, one prompt or all, and the count of stands it was said at.
    word: Option<(Option<String>, Value)>,
}

impl Run {
    pub(crate) fn new() -> Self {
        let mut chat = Chat::new();
        chat.rig.store_held = Some(Vec::new());
        Self {
            chat,
            made: 0,
            puts: BTreeMap::new(),
            removes: BTreeMap::new(),
            promised: BTreeSet::new(),
            gone: BTreeSet::new(),
            given: BTreeMap::new(),
            taken: BTreeSet::new(),
            open: Vec::new(),
            turn: false,
            stopped: false,
            over: false,
            word: None,
        }
    }

    /// A person's word to go on, with the count the client was told last, as it would name it
    /// when it says the word again.
    fn say(&mut self, on: Option<String>) {
        let told = self.chat.told_whole(self.chat.me);
        let stands = told.map(|queue| queue["stands"].clone());
        self.word = stands.map(|stands| (on, stands));
    }

    fn key(&self, at: usize) -> Option<String> {
        (self.made > 0).then(|| format!("k{}", at % self.made))
    }

    fn fresh(&mut self) -> String {
        self.made += 1;
        format!("k{}", self.made - 1)
    }

    /// Whether a prompt waits, or is about to.
    fn waits(&self) -> bool {
        let mut waits = self.promised.difference(&self.gone);
        !self.puts.is_empty() || waits.any(|key| !self.taken.contains(key))
    }

    /// Whether anything runs, waits, or is about to.
    fn busy(&self) -> bool {
        self.turn || !self.open.is_empty() || self.waits()
    }

    /// A person's word that lets the queue go on, `on` one prompt or on all of it.
    fn word(&mut self, on: Option<&str>) {
        self.stopped = false;
        for (key, given) in &mut self.given {
            if *given == Given::Unsure && on.is_none_or(|on| on == key) {
                *given = Given::Not;
            }
        }
    }

    /// A new prompt, `put` as its client does.
    fn put(&mut self, put: impl FnOnce(&mut Chat, &str) -> ReqId) {
        let key = self.fresh();
        let req = put(&mut self.chat, &key);
        self.puts.insert(req, (key, None));
    }

    pub(crate) fn step(&mut self, op: Op) -> Result<(), TestCaseError> {
        match op {
            Op::Put => self.put(Chat::put),
            Op::Write => {
                self.stopped = false;
                self.put(Chat::write);
            }
            Op::Again(at) => {
                if let Some(key) = self.key(at) {
                    let req = self.chat.put(&key);
                    self.puts.insert(req, (key, None));
                }
            }
            Op::Edit(at) => {
                if let Some(old) = self.key(at) {
                    let key = self.fresh();
                    let req = self.chat.put_instead(&key, &[&old]);
                    self.puts.insert(req, (key, Some(old)));
                }
            }
            Op::Remove(at) => {
                if let Some(key) = self.key(at) {
                    let req = self.chat.ask("remove", &key);
                    self.removes.insert(req, key);
                }
            }
            // Its answer was lost: it is no new word, whatever came since.
            Op::Late => {
                if let Some((on, stands)) = &self.word {
                    self.chat.again(on.as_deref(), stands);
                }
            }
            Op::Now(at) => {
                if let Some(key) = self.key(at) {
                    self.say(Some(key.clone()));
                    self.word(Some(&key));
                    self.chat.ask("now", &key);
                }
            }
            Op::Resume => {
                self.say(None);
                self.word(None);
                self.chat.resume();
            }
            Op::Stop => {
                // With nothing to stop and nothing waiting it stops nothing.
                self.stopped = self.busy();
                self.over = !self.turn && self.open.is_empty();
                self.chat.stop();
            }
            // One at a time: what an agent makes of two is its own.
            Op::Plain if self.open.iter().any(|asked| key_of(asked).is_none()) => {}
            Op::Plain => self.chat.plain(),
            Op::Store => self.store(),
            Op::Take => {
                if !self.open.is_empty() {
                    let asked = self.open.remove(0);
                    if let Some(key) = key_of(&asked) {
                        self.taken.insert(key);
                    }
                    self.turn = true;
                    self.chat.took(&asked);
                }
            }
            Op::Refuse => {
                if let Some(asked) = self.open.pop() {
                    if let Some(key) = key_of(&asked) {
                        self.given.insert(key, Given::Not);
                    }
                    self.chat.rig.refuse(&asked, -32603, "no");
                }
            }
            Op::End(stop) => {
                if std::mem::take(&mut self.turn) {
                    self.chat.rig.update("h-1", &idle(stop));
                    self.over = true;
                }
            }
            Op::Die => {
                if self.chat.rig.harness.is_some() {
                    self.lost();
                    // Long since the last, so it is started again at once.
                    self.chat.rig.now += 10 * 60 * 1000;
                    self.chat.agent_ends();
                    self.chat.rig.harness = None;
                }
            }
            Op::Restart(kept) => self.restart(kept),
        }
        self.look()
    }

    fn store(&mut self) {
        let held = self.chat.rig.store_held.as_mut().unwrap();
        if !held.is_empty() {
            let (ask, call) = held.remove(0);
            let answer = self.chat.rig.store(call);
            self.chat.rig.feed(Input::Store(ask, answer));
        }
    }

    /// Whoever had what the agent was given is gone.
    fn lost(&mut self) {
        self.turn = false;
        for asked in self.open.drain(..) {
            if let Some(key) = key_of(&asked) {
                self.given.insert(key, Given::Unsure);
            }
        }
    }

    fn restart(&mut self, kept: usize) {
        self.lost();
        let held = self.chat.rig.store_held.take().unwrap();
        for (_, call) in held.into_iter().take(kept) {
            self.chat.rig.store(call);
        }
        // One the agent took, whose leaving was not kept yet, is unsure too.
        for row in self.chat.rig.queues.rows.iter().filter(|row| row.going) {
            let key = row.key.as_str().to_owned();
            self.given.insert(key, Given::Unsure);
        }
        let chat = std::mem::replace(&mut self.chat, Chat::new());
        self.chat = chat.restarted();
        self.chat.rig.store_held = Some(Vec::new());
        // What was asked and not answered may have been done.
        let asked = std::mem::take(&mut self.puts).into_values();
        let instead = asked.filter_map(|(_, instead)| instead);
        for key in instead.chain(std::mem::take(&mut self.removes).into_values()) {
            self.promised.remove(&key);
        }
        self.stopped = false;
    }

    /// Reads what came of the step: what the agent was given, and what was answered.
    fn look(&mut self) -> Result<(), TestCaseError> {
        while self.chat.rig.was_asked("session/resume") {
            let asked = self.chat.rig.take("session/resume");
            self.chat.rig.answer(&asked, json!({ "configOptions": [] }));
        }
        self.answers();
        while self.chat.rig.was_asked("session/prompt") {
            let asked = self.chat.rig.take("session/prompt");
            if let Some(key) = key_of(&asked) {
                let before = self.given.insert(key.clone(), Given::Has);
                let again = !matches!(before, None | Some(Given::Not));
                prop_assert!(!again, "{key} was given twice ({before:?})");
                prop_assert!(!self.gone.contains(&key), "{key} was taken out");
                prop_assert!(!self.turn && self.open.is_empty(), "{key} beside another");
                prop_assert!(!self.stopped, "{key} after a stop");
            }
            self.open.push(asked);
        }
        self.stopped &= if self.over { self.waits() } else { self.busy() };
        Ok(())
    }

    fn answers(&mut self) {
        let chat = &self.chat;
        let state = |answer: &Value| answer["state"].as_str().map(str::to_owned);
        let (promised, gone) = (&mut self.promised, &mut self.gone);
        self.puts.retain(|req, (key, instead)| {
            let Some(answer) = chat.answer(*req) else {
                return true;
            };
            if matches!(
                state(&answer).as_deref(),
                Some("waiting" | "sending" | "unsure")
            ) {
                promised.insert(key.clone());
                gone.extend(instead.take());
            }
            false
        });
        self.removes.retain(|req, key| {
            let Some(answer) = chat.answer(*req) else {
                return true;
            };
            if answer["removed"] == true {
                gone.insert(key.clone());
            }
            false
        });
    }

    /// Everything the store was asked is answered: the queue is at rest, and is looked at whole.
    pub(crate) fn rest(&mut self) -> Result<Value, TestCaseError> {
        while (self.chat.rig.store_held.as_ref()).is_some_and(|held| !held.is_empty()) {
            self.store();
            self.look()?;
        }
        self.chat.rig.store_held = None;
        let queue = self.chat.queue();
        self.chat.rig.store_held = Some(Vec::new());
        let waits = keys(&queue);
        // One that opens an empty queue is told nothing of it.
        let told = self.chat.told_whole(self.chat.me);
        if let Some(told) = told.filter(|told| !(waits.is_empty() && keys(told).is_empty())) {
            prop_assert_eq!(&told, &queue, "a watcher was told another");
        }
        let still = self.turn || !self.open.is_empty();
        let stands = queue.get("held").is_some();
        prop_assert!(waits.is_empty() || stands || still, "stuck: {}", queue);
        prop_assert!(!stands || !waits.is_empty(), "nothing stands: {}", queue);
        for key in self.promised.difference(&self.gone) {
            let there = self.taken.contains(key) || waits.contains(key);
            prop_assert!(there, "{key} is lost: {queue}");
        }
        for key in &waits {
            prop_assert!(!self.gone.contains(key), "{key} is back");
        }
        Ok(queue)
    }

    /// A person sees it through: every prompt promised and not taken out reaches the agent.
    pub(crate) fn see_through(&mut self) -> Result<(), TestCaseError> {
        for _ in 0..200 {
            let queue = self.rest()?;
            if keys(&queue).is_empty() && self.open.is_empty() {
                break;
            }
            if self.open.is_empty() {
                self.step(Op::End("end_turn"))?;
                self.step(Op::Resume)?;
            } else {
                self.step(Op::Take)?;
            }
        }
        for key in self.promised.difference(&self.gone) {
            prop_assert!(self.taken.contains(key), "{key} never went");
        }
        Ok(())
    }
}

/// The key of a prompt of the queue; none for one of `session/prompt` alone.
fn key_of(asked: &Asked) -> Option<String> {
    asked.params["idempotencyKey"].as_str().map(str::to_owned)
}
