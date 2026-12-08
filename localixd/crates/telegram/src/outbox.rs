//! The calls to the chat, one at a time and in order, so an answer's messages arrive as written
//! even when Telegram makes one of them wait. A 429 holds every queued call until its
//! `retry_after` has passed (a due moment, E5): the call it refused goes back to the front,
//! and a status edit waiting in the queue is replaced by a newer edit of the same message, never
//! sent twice. Answers to pressed buttons do not queue: Telegram expects them at once.

use std::collections::VecDeque;
use std::time::Duration;

use localixd_contracts::time::Now;

use crate::ids::{CallId, MessageId};
use crate::io::{Api, Effect};

/// The queue of chat calls.
#[derive(Debug, Default)]
pub(crate) struct Outbox {
    queue: VecDeque<(CallId, Api)>,
    flight: Option<(CallId, Api)>,
    held_until: Option<Now>,
}

/// The message a call edits, when it is an edit.
fn edits(api: &Api) -> Option<MessageId> {
    match api {
        Api::EditMessage { message, .. } => Some(*message),
        Api::SendMessage { .. }
        | Api::DeleteMessage { .. }
        | Api::AnswerCallbackQuery { .. }
        | Api::CreateForumTopic { .. }
        | Api::SetMyCommands { .. } => None,
    }
}

impl Outbox {
    /// Queues a call at the back.
    pub(crate) fn push(&mut self, call: CallId, api: Api) {
        self.queue.push_back((call, api));
    }

    /// Queues an edit that supersedes any edit of the same message still waiting, which is
    /// dropped; its call is answered so the caller forgets it.
    pub(crate) fn push_edit(&mut self, call: CallId, api: Api) -> Option<CallId> {
        let message = edits(&api);
        let waiting = self
            .queue
            .iter_mut()
            .find(|(_, queued)| message.is_some() && edits(queued) == message);
        if let Some(slot) = waiting {
            let (old, _) = std::mem::replace(slot, (call, api));
            Some(old)
        } else {
            self.queue.push_back((call, api));
            None
        }
    }

    /// Whether the chat may be written to at `now`.
    pub(crate) fn open_at(&self, now: Now) -> bool {
        self.held_until.is_none_or(|until| until <= now)
    }

    /// The next call out, when none is out and nothing holds the chat.
    pub(crate) fn flush(&mut self, now: Now, out: &mut Vec<Effect>) {
        if !self.open_at(now) {
            return;
        }
        self.held_until = None;
        if self.flight.is_some() {
            return;
        }
        if let Some((call, api)) = self.queue.pop_front() {
            out.push(Effect::Call {
                call,
                api: api.clone(),
            });
            self.flight = Some((call, api));
        }
    }

    /// The call out ended; `true` when it was this queue's.
    pub(crate) fn finish(&mut self, call: CallId) -> bool {
        let ours = self.flight.as_ref().is_some_and(|(out, _)| *out == call);
        if ours {
            self.flight = None;
        }
        ours
    }

    /// Telegram refused `call` with 429: the chat is held for `retry_after`, and the call goes
    /// back to the front unless `again` is false (an edit a later draw replaces).
    pub(crate) fn flood(&mut self, now: Now, call: CallId, retry_after: Duration, again: bool) {
        let until = now.after(retry_after);
        self.held_until = Some(self.held_until.map_or(until, |held| held.max(until)));
        if let Some((out, api)) = self.flight.take() {
            if out != call {
                self.flight = Some((out, api));
            } else if again {
                self.queue.push_front((out, api));
            }
        }
    }

    /// When the hold ends, while something waits for it.
    pub(crate) fn next_due(&self) -> Option<Now> {
        self.held_until.filter(|_| !self.queue.is_empty())
    }
}
