//! What each step of a queue comes to (`step.rs`): decided on the line as the store has it
//! ([`run`]), and done once the store has kept what it wrote ([`done`]).

use std::collections::BTreeSet;

use localixd_contracts::acp::Error;
use localixd_contracts::ext::queue::{
    PromptKey, QUEUE_BYTES, QUEUE_MAX, QueueGetResult, QueueNowResult, QueuePutResult,
    QueueRemoveResult, QueuedState,
};
use localixd_contracts::ids::SessionId;
use localixd_contracts::store::QueueWrite;
use serde::Serialize;
use serde_json::{Value, json};

use super::item::Item;
use super::line::{Going, Line};
use super::spent::Spent;
use super::step::{Step, Then, write};
use crate::World;
use crate::access::invalid_reason;
use crate::machine::Caller;

/// What a step is decided with, besides the line.
pub(super) struct Around<'a> {
    pub(super) session: &'a SessionId,
    pub(super) spent: &'a mut Spent,
    /// Now on the wall clock.
    pub(super) now: u64,
    /// Whether a prompt may go to the session's agent at once, the queue aside.
    pub(super) free: bool,
    /// How many bytes every queue may still take together (S6).
    pub(super) room: usize,
}

impl Around<'_> {
    /// Where the prompt `key` stands: in the line, or what became of it.
    fn state(&self, line: &Line, key: &PromptKey) -> Option<QueuedState> {
        (line.state(key)).or_else(|| self.spent.state(self.session, key))
    }
}

/// Answers a call.
fn answer(world: &mut World, from: Caller, result: &impl Serialize) {
    world.answer_with(from.conn, from.req, result);
}

/// Does `step`, or says what is to be written first.
pub(super) fn run(
    line: &mut Line,
    world: &mut World,
    around: &Around<'_>,
    step: Step,
) -> Option<(QueueWrite, Then)> {
    let mut change = write(around.session, around.now);
    match step {
        Step::Gone(gone) => {
            change.gone = gone;
            Some((change, Then::Told))
        }
        Step::Waits(key) => {
            let item = line.waiting(&key)?;
            change.moved = vec![(key, item.place, item.unsure)];
            Some((change, Then::Told))
        }
        Step::Get { from, key } => {
            let going = line.going.as_ref().map(Going::item);
            let item = (going.filter(|item| item.key == key)).or_else(|| line.waiting(&key));
            let result = QueueGetResult {
                prompt: item.map(Item::whole),
                state: around.state(line, &key).map(Into::into),
                meta: None,
            };
            answer(world, from, &result);
            None
        }
        Step::Resume { from, stands } => {
            if line.go_on(stands) {
                for item in line.items.values_mut() {
                    item.unsure = false;
                }
            }
            world.answer(from.conn, from.req, Ok(json!({})));
            None
        }
        Step::Remove { from, key } => {
            if line.takeable(&key).is_some() {
                change.gone = vec![(key.clone(), false)];
                return Some((change, Then::Removed { from, key }));
            }
            let state = around.state(line, &key).map(Into::into);
            let (removed, meta) = (false, None);
            let result = QueueRemoveResult {
                removed,
                state,
                meta,
            };
            answer(world, from, &result);
            None
        }
        Step::Now {
            from,
            key,
            cancel,
            stands,
        } => {
            let Some(place) = first(line, &key) else {
                // On its way already, it only has to go on.
                if line.state(&key).is_some() {
                    line.go_on(stands);
                }
                let state = around.state(line, &key).map(Into::into);
                answer(world, from, &QueueNowResult { state, meta: None });
                return None;
            };
            change.moved = vec![(key.clone(), place, false)];
            let then = Then::First {
                from,
                key,
                place,
                cancel,
                stands,
            };
            Some((change, then))
        }
        Step::Put {
            from,
            item,
            instead,
            resume,
        } => put(line, world, around, (from, *item), (instead, resume)),
    }
}

/// The place the waiting prompt `key` has once it is first.
fn first(line: &Line, key: &PromptKey) -> Option<i64> {
    let item = line.waiting(key)?;
    let first = line.items.keys().next() == Some(&item.place) && line.going.is_none();
    Some(if first { item.place } else { line.end(true) })
}

/// A put: nothing for a key known already; else the prompt in its place, on its way at once when
/// nothing is before it.
fn put(
    line: &Line,
    world: &mut World,
    around: &Around<'_>,
    (from, item): (Caller, Item),
    (instead, resume): (Vec<PromptKey>, Option<u64>),
) -> Option<(QueueWrite, Then)> {
    if let Some(state) = around.state(line, &item.key) {
        let state = state.into();
        answer(world, from, &QueuePutResult { state, meta: None });
        return None;
    }
    // Written over a queue that stands, it lets it go on and is first.
    let resume = resume.filter(|stands| line.stops() && *stands == line.stands);
    let item = match placed(line, around, item, (&instead, resume.is_some())) {
        Ok(item) => item,
        Err(reason) => {
            world.answer(from.conn, from.req, Err(invalid_reason(&reason)));
            return None;
        }
    };
    let next = line
        .items
        .keys()
        .next()
        .is_none_or(|first| item.place < *first);
    let goes_on = resume.is_some() || !line.stops();
    let going = around.free && goes_on && next && line.going.is_none();
    let mut change = write(around.session, around.now);
    change.gone = instead.iter().map(|key| (key.clone(), false)).collect();
    change.put = Some(item.row(around.session, going));
    let then = Then::Put {
        from,
        item: Box::new(item),
        instead,
        resume,
        going,
    };
    Some((change, then))
}

/// `item` given its place, that of `instead`, else `first` or last; or why the queue does not take
/// it.
pub(super) fn placed(
    line: &Line,
    around: &Around<'_>,
    mut item: Item,
    (instead, first): (&[PromptKey], bool),
) -> Result<Item, String> {
    let named: BTreeSet<&PromptKey> = instead.iter().collect();
    let mut place = None;
    let mut freed = 0;
    for key in &named {
        let Some(waiting) = line.takeable(key) else {
            return Err(format!(
                "the prompt {key} waits no more, so nothing takes its place"
            ));
        };
        freed += waiting.bytes;
        place = Some(place.map_or(waiting.place, |at: i64| at.min(waiting.place)));
    }
    if line.all().count() - named.len() >= QUEUE_MAX {
        return Err(format!(
            "at most {QUEUE_MAX} prompts wait in one chat: send or remove one first"
        ));
    }
    let held: usize = line.all().map(|item| item.bytes).sum();
    let mib = 1024 * 1024;
    if (held - freed).saturating_add(item.bytes) > QUEUE_BYTES {
        return Err(format!(
            "the prompts that wait in one chat hold at most {} MiB together",
            QUEUE_BYTES / mib
        ));
    }
    if item.bytes > around.room.saturating_add(freed) {
        return Err("too much waits on this machine already: send or remove some first".to_owned());
    }
    item.place = place.unwrap_or_else(|| line.end(first));
    Ok(item)
}

/// Does what a write was for, once the store has kept it.
pub(super) fn done(line: &mut Line, world: &mut World, around: &mut Around<'_>, then: Then) {
    match then {
        Then::Known => line.known = true,
        Then::Told => {}
        Then::Armed(key) => {
            if let Some(item) = line.take(&key) {
                line.going = Some(Going::Armed(item));
            }
        }
        Then::Put {
            from,
            item,
            instead,
            resume,
            going,
        } => {
            for key in &instead {
                line.take(key);
                around.spent.add(around.session, key, false, around.now);
            }
            line.changed = true;
            let state = if going {
                line.going = Some(Going::Armed(*item));
                QueuedState::Sending
            } else {
                line.items.insert(item.place, *item);
                QueuedState::Waiting
            };
            if let Some(stands) = resume {
                line.go_on(stands);
            }
            let state = state.into();
            answer(world, from, &QueuePutResult { state, meta: None });
        }
        Then::Removed { from, key } => {
            line.take(&key);
            line.settled();
            around.spent.add(around.session, &key, false, around.now);
            let result = QueueRemoveResult {
                removed: true,
                state: Some(QueuedState::Removed.into()),
                meta: None,
            };
            answer(world, from, &result);
        }
        Then::First {
            from,
            key,
            place,
            cancel,
            stands,
        } => {
            // Another marked and not handed over goes after it.
            if let Some(Going::Armed(other)) =
                (line.going).take_if(|going| matches!(going, Going::Armed(_)))
            {
                line.back(other);
            }
            if let Some(mut item) = line.take(&key) {
                let goes = line.go_on(stands);
                item.place = place;
                item.unsure &= !goes;
                // Written as one that did not go, which its place alone was meant to say.
                if item.unsure {
                    line.steps.push_back(Step::Waits(key.clone()));
                }
                line.items.insert(place, item);
                line.rush = goes.then_some(cancel);
            }
            let state = line.state(&key).map(Into::into);
            answer(world, from, &QueueNowResult { state, meta: None });
        }
    }
}

/// Why the store's refusal of a write is answered as it is.
pub(super) fn not_kept() -> Error {
    crate::access::internal_details("the store did not keep the change of the queue")
}

/// The content blocks of a put, when they are a prompt ACP takes: without what a client wrote in
/// their `_meta` for itself, as every other client of the session is told them (D4).
pub(super) fn read(
    session: &SessionId,
    prompt: Vec<localixd_contracts::wire::Meta>,
) -> Result<Value, Error> {
    let prompt = Value::Array(prompt.into_iter().map(Value::Object).collect());
    let prompt = crate::boundary::crossed(prompt);
    if prompt.as_array().is_none_or(Vec::is_empty) {
        return Err(invalid_reason("a prompt has at least one content block"));
    }
    let asked = json!({ "sessionId": session.as_str(), "prompt": prompt });
    let read: Result<localixd_contracts::acp::PromptRequest, Error> =
        crate::route::params_ref(&asked);
    read.map(|_| prompt)
}
