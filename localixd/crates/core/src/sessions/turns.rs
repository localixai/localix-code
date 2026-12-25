//! A session's turns and what a client asks of an open session: a prompt is answered once its
//! harness has taken it (v2: the `messageId`), the turn reported by the harness's `state_update`s
//! to every watcher; one sent again with its key is answered as the first (`prompt_keys.rs`). A
//! turn goes on when the client that started it leaves; only `session/cancel` stops it (D6).

use std::collections::BTreeSet;

use localixd_contracts::acp::Error;
use localixd_contracts::ids::SessionId;
use localixd_contracts::meta::{TurnSource, TurnStop};
use serde_json::{Value, json};

use super::feed::JoinFrom;
use super::live::Work;
use super::prompt::{By, Prompt, Untaken, is_queued};
use super::prompt_keys::{Once, stamp};
use super::wait::PromptedWait;
use super::{Event, Sessions, Wait, Waiting};
use crate::effect::StoreCall;
use crate::machine;
use crate::{ConnId, World};

impl Sessions {
    pub(super) fn prompt(&mut self, world: &mut World, id: &SessionId, prompt: Prompt) {
        let by = prompt.by;
        let watching =
            |peers: &BTreeSet<ConnId>| (by.client()).is_none_or(|from| peers.contains(&from.conn));
        if let Some(from) = by.client()
            && (self.closed.get(&from.conn)).is_some_and(|closed| closed.contains(id))
        {
            let error = Error::session_not_found(id.as_str().to_owned());
            return world.answer(from.conn, from.req, Err(error));
        }
        if let Some(key) = &prompt.key {
            let (once, evicted) = self.prompts.once(id, key, by);
            for waiter in evicted {
                let error = Error::internal_error().data("prompt resend queue evicted");
                waiter.tell(
                    world,
                    (id, key),
                    Err(Untaken::Refused { error, sure: false }),
                );
            }
            match once {
                Once::Put => {}
                Once::Wait => return,
                Once::Answered(answer) => return by.tell(world, (id, key), Ok(answer)),
            }
        }
        let ready = self.live.get(id).is_some_and(|live| {
            live.open
                && !live.opening
                && !live.moving
                && live.queue.is_empty()
                && watching(&live.peers)
        }) && self.to_check(world, id).is_none();
        let work = Work::Prompt(prompt);
        if !ready {
            self.attach(world, id.clone(), work);
        } else if by.client().is_some() || !self.overruled(world, id, &work) {
            // A client's was let through the gate in this step; one of the queue waited.
            self.put(world, id, work);
        }
    }

    /// What waited for its session to open: an option is set; a prompt's client joins from now
    /// on if it does not watch yet, then the prompt is put.
    pub(super) fn put_ready(&mut self, world: &mut World, id: &SessionId, work: Work) {
        if let Work::Configure { from, raw, .. } = work {
            return self.configure(world, from, id.clone(), raw);
        }
        if let Some(from) = work.from()
            && !self.watches(id, from.conn)
        {
            let now = JoinFrom::after(self.now_of(id), false);
            self.join(world, id, from.conn, &now);
        }
        self.put(world, id, work);
    }

    /// Fails a queued or pending `work` before it reached the harness, settling any duplicate
    /// callers waiting on its prompt `idempotencyKey` so none are dropped unanswered (D3).
    pub(super) fn fail_work(
        &mut self,
        world: &mut World,
        id: &SessionId,
        work: &Work,
        why: impl Into<Untaken>,
    ) {
        let why = why.into();
        let error = why.error().clone();
        if let Work::Prompt(Prompt { by, key, .. }) = work {
            let key = key.as_deref().unwrap_or_default();
            for waiter in self.prompts.answered(id, key, &Err(error)) {
                waiter.tell(world, (id, key), Err(why.clone()));
            }
            return by.tell(world, (id, key), Err(why));
        }
        let Some(from) = work.from() else {
            return self.not_opened_behind(world, id, &error);
        };
        world.answer(from.conn, from.req, Err(error));
    }

    /// Puts a prompt to the session's harness: the turn begins at once, so an opening that
    /// starts now joins it instead of replaying under it.
    fn put(&mut self, world: &mut World, id: &SessionId, work: Work) {
        let refused = match self.live.get(id) {
            None => Some(Error::session_not_found(id.as_str().to_owned()).into()),
            Some(live) => {
                (live.halted && is_queued(&work)).then(|| Untaken::Halted(super::queued::halted()))
            }
        };
        if let Some(why) = refused {
            return self.fail_work(world, id, &work, why);
        }
        let Work::Prompt(Prompt {
            by, mut raw, key, ..
        }) = work
        else {
            return;
        };
        let Some(live) = self.live.get_mut(id) else {
            return;
        };
        let fresh = !live.running;
        live.trailing = None;
        live.prompting += 1;
        let (harness, harness_session) = (live.harness.clone(), live.harness_session.clone());
        // Not yet kept is not yet written in: the prompt names it until its harness does (D5).
        if fresh
            && !live.kept
            && live.title.is_none()
            && let Some(title) = super::titles::of_prompt(&raw["prompt"])
        {
            let session = id.clone();
            world.emit(machine::Event::Sessions(Event::Titled { session, title }));
        }
        // Its first turn: the session stays in its harness from now on.
        self.narrow(world, id);
        self.begin_turn(world, id);
        let keyed = key.is_some();
        let key = key.unwrap_or_else(|| uuid(world));
        self.prompts.taking(id, &key);
        // Told to every watcher when the agent does not say it: cut as it is for the agent (D4).
        let prompt = crate::boundary::crossed(raw["prompt"].clone());
        raw["sessionId"] = harness_session.into();
        let err_id = id.clone();
        let err_key = key.clone();
        let waiting = Wait::Prompted(Box::new(PromptedWait {
            by,
            id: id.clone(),
            key,
            keyed,
            fresh,
            prompt,
        }));
        if let Err(error) = world.ask_harness(
            &harness,
            "session/prompt",
            raw,
            machine::Waiting::Sessions(Waiting(waiting)),
        ) {
            self.prompted(
                world,
                Wait::Prompted(Box::new(PromptedWait {
                    by,
                    id: err_id,
                    key: err_key,
                    keyed,
                    fresh,
                    prompt: Value::Null,
                })),
                Err(error),
            );
        }
    }

    /// The harness took the prompt, or refused it.
    pub(super) fn prompted(
        &mut self,
        world: &mut World,
        waiting: Wait,
        result: Result<Value, Error>,
    ) {
        let Wait::Prompted(prompted) = waiting else {
            return;
        };
        let PromptedWait {
            by,
            id,
            key,
            keyed,
            fresh,
            prompt,
        } = *prompted;
        let (mut sure, mut ends) = (true, false);
        if let Some(live) = self.live.get_mut(&id) {
            live.prompting = live.prompting.saturating_sub(1);
        }
        if let Ok(answer) = &result {
            self.keep(world, &id);
            let message = answer["messageId"].as_str().unwrap_or_default().to_owned();
            if !self.prompts.took(&id, &key, &message) {
                let mut update = json!({ "sessionUpdate": "user_message", "messageId": message, "content": prompt });
                stamp(&mut update, &key);
                self.broadcast(world, &id, update, None);
            }
        } else {
            let runs = (self.live.get(&id))
                .is_some_and(|live| world.pool().running(&live.harness).is_some());
            let reported = self.prompts.reported(&id, &key);
            // The harness said the message, then ended: it has it, and its turn fails with it.
            if by == By::Queue && reported && !runs {
                for waiter in self.prompts.answered(&id, &key, &result) {
                    let result = result.clone();
                    let unsure = |error| Untaken::Refused { error, sure: false };
                    waiter.tell(world, (&id, &key), result.map_err(unsure));
                }
                return by.tell(world, (&id, &key), Ok(Value::Null));
            }
            sure = runs && !reported;
            self.prompts.dropped(&id, &key);
            // The turn it began ends with it. Its queue hears first what became of the prompt: a
            // stop asked of the two is decided on it, as the turn never was one.
            ends = fresh;
            if ends && by.client().is_some() {
                self.end_turn(world, &id);
            }
        }
        let told =
            |result: Result<Value, Error>| result.map_err(|error| Untaken::Refused { error, sure });
        if keyed {
            for waiter in self.prompts.answered(&id, &key, &result) {
                waiter.tell(world, (&id, &key), told(result.clone()));
            }
        }
        by.tell(world, (&id, &key), told(result));
        if ends && by == By::Queue {
            self.end_turn(world, &id);
        }
    }

    /// The harness took the session's first prompt, or runs a turn of it: it keeps the session
    /// from now on, and so does the store's id map (D5).
    pub(super) fn keep(&mut self, world: &mut World, id: &SessionId) {
        let Some(live) = self.live.get_mut(id).filter(|live| !live.kept) else {
            return;
        };
        live.kept = true;
        let waiting = machine::Waiting::Sessions(Waiting(Wait::Written));
        world.store(StoreCall::Keep(id.clone()), waiting);
    }

    /// A turn began: a client that joins from now on gets it from here.
    pub(super) fn begin_turn(&mut self, world: &mut World, id: &SessionId) {
        if self.live.get(id).is_none_or(|live| live.running) {
            return;
        }
        self.flush(world, id);
        let next = self.streams.get(id).map_or(1, |stream| stream.last() + 1);
        self.new_turn(world, id);
        if let Some(live) = self.live.get_mut(id) {
            live.running = true;
            live.turn_from = Some(next);
        }
        self.turned(world, id);
    }

    /// The turn ended: its updates go into the book, ready for the next opening; a session
    /// nobody watches now counts among those held.
    pub(super) fn end_turn(&mut self, world: &mut World, id: &SessionId) {
        let Some(live) = self.live.get_mut(id).filter(|live| live.running) else {
            return;
        };
        live.running = false;
        live.turn_from = None;
        let stop = live.stop;
        let session = id.clone();
        world.emit(machine::Event::Sessions(Event::Ended { session, stop }));
        self.flush(world, id);
        self.streams.counted(id, super::stream::Stream::fold);
        self.turned(world, id);
        self.settle_later(world, id);
        self.settled(world, id);
    }

    /// The turn cannot go on: watchers get v2's idle error `state_update`.
    pub(super) fn fail_turn(&mut self, world: &mut World, id: &SessionId, message: &str) {
        if !self.live.get(id).is_some_and(|live| live.running) {
            return;
        }
        let update = json!({ "sessionUpdate": "state_update", "state": "idle", "stopReason": "error", "error": { "code": -32603, "message": message } });
        self.broadcast(world, id, update, None);
        if let Some(live) = self.live.get_mut(id) {
            live.stop = Some(TurnStop::Error);
            live.source = TurnSource::Daemon;
            live.said = super::turn_state::Said::Idle;
        }
        self.end_turn(world, id);
    }

    /// Stops the turn; every question it left open is answered as cancelled.
    pub(super) fn cancel(&mut self, world: &mut World, id: &SessionId) {
        let Some(live) = self.live.get(id) else {
            return;
        };
        let (open, harness, harness_session) = (
            live.open,
            live.harness.clone(),
            live.harness_session.clone(),
        );
        self.cancel_asks(world, id);
        if open {
            world.notify_harness(
                &harness,
                "session/cancel",
                json!({ "sessionId": harness_session }),
            );
        }
    }
}

/// A fresh UUID v4 from the run's random numbers: the daemon's own key for a prompt sent
/// without one.
fn uuid(world: &mut World) -> String {
    let (high, low) = (world.random(), world.random());
    let bytes: u128 =
        (u128::from(high) << 64 | u128::from(low)) & !(0xF000 << 64) & !(0xC000_0000_0000_0000);
    let bytes = bytes | (0x4000 << 64) | 0x8000_0000_0000_0000;
    let hex = format!("{bytes:032x}");
    let part = |from: usize, to: usize| hex.get(from..to).unwrap_or_default().to_owned();
    format!(
        "{}-{}-{}-{}-{}",
        part(0, 8),
        part(8, 12),
        part(12, 16),
        part(16, 20),
        part(20, 32)
    )
}
