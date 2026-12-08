//! What the channel does with the end of each call it asked for: a status on screen or gone,
//! a topic made, a request's message known, a 429 holding the chat; and the statuses drawn
//! again when their gap is up. A call refused by a 429 is sent again after the hold, but a
//! status edit is not: the next draw replaces it.

use localixd_contracts::ids::SessionId;
use localixd_contracts::time::Now;

use crate::callback::Short;
use crate::channel::{Channel, Purpose};
use crate::ids::CallId;
use crate::io::{Api, Effect, Note, Outcome};
use crate::turn::Status;

impl Channel {
    pub(crate) fn done(
        &mut self,
        now: Now,
        call: CallId,
        outcome: &Outcome,
        out: &mut Vec<Effect>,
    ) {
        let purpose = self.purposes.remove(&call);
        if let Outcome::Flood { retry_after } = *outcome {
            out.push(Effect::Note(Note::Flood { retry_after }));
            let again = match purpose {
                Some(Purpose::Edit(session)) => {
                    if let Some(turn) = self.turns.get_mut(&session) {
                        turn.dirty = true;
                    }
                    false
                }
                Some(purpose) => {
                    self.purposes.insert(call, purpose);
                    true
                }
                None => true,
            };
            self.outbox.flood(now, call, retry_after, again);
            return;
        }
        self.outbox.finish(call);
        if let Outcome::Failed(reason) = outcome {
            out.push(Effect::Note(Note::CallFailed {
                call,
                reason: reason.clone(),
            }));
        }
        match purpose {
            Some(Purpose::Status(session)) => self.status_sent(now, &session, call, outcome),
            Some(Purpose::Topic(target)) => self.topic_made(target, outcome, out),
            Some(Purpose::Ask(short)) => self.ask_sent(short, outcome),
            Some(Purpose::Edit(_)) | None => {}
        }
    }

    fn status_sent(&mut self, now: Now, session: &SessionId, call: CallId, outcome: &Outcome) {
        let message = match outcome {
            Outcome::Sent(message) => Some(*message),
            Outcome::Topic(_) | Outcome::Done | Outcome::Flood { .. } | Outcome::Failed(_) => None,
        };
        let turn = self
            .turns
            .get_mut(session)
            .filter(|turn| turn.status == Status::Sending(call));
        match (turn, message) {
            (Some(turn), Some(message)) => {
                turn.status = Status::Shown {
                    message,
                    drawn_at: now,
                };
            }
            (Some(turn), None) => turn.status = Status::Gone,
            (None, Some(message)) => self.delete(message),
            (None, None) => {}
        }
    }

    /// The statuses due to be drawn again, queued; an older draw still waiting is replaced.
    pub(crate) fn redraw(&mut self, now: Now) {
        let gap = self.settings.edit_gap;
        let due: Vec<SessionId> = self
            .turns
            .iter()
            .filter(|(_, turn)| turn.edit_at(gap).is_some_and(|at| at <= now))
            .map(|(session, _)| session.clone())
            .collect();
        for session in due {
            let Some(chat) = self.owner().map(|paired| paired.chat) else {
                return;
            };
            let Some(turn) = self.turns.get_mut(&session) else {
                continue;
            };
            let Status::Shown { message, .. } = turn.status else {
                continue;
            };
            turn.status = Status::Shown {
                message,
                drawn_at: now,
            };
            turn.dirty = false;
            let text = turn.draw(self.settings.tool_lines);
            let call = self.next_call();
            let api = Api::EditMessage {
                chat,
                message,
                text,
                keyboard: None,
            };
            if let Some(replaced) = self.outbox.push_edit(call, api) {
                self.purposes.remove(&replaced);
            }
            self.purposes.insert(call, Purpose::Edit(session));
        }
    }

    fn ask_sent(&mut self, short: u32, outcome: &Outcome) {
        if let (Some(Short::Ask(ask)), Outcome::Sent(message)) =
            (self.shorts.get_mut(short), outcome)
        {
            ask.message = Some(*message);
        }
    }
}
