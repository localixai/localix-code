//! A bot driven as Telegram and the daemon would drive it: updates written as Telegram sends
//! them, every call answered as Telegram answers it (a sent message gets the next id, a topic the
//! next topic id), the clock moved by hand.

#![allow(
    dead_code,
    clippy::expect_used,
    clippy::unwrap_used,
    reason = "each test file uses its own part of the harness, and a broken script is its failure"
)]

use std::time::Duration;

use localixd_contracts::ids::SessionId;
use localixd_contracts::time::Now;
use localixd_telegram::{
    Api, CallId, Channel, Effect, Input, MessageId, NewRequest, Outcome, PairingCode, Settings,
    ThreadId,
};
use serde_json::{Value, json};

/// The owner: their user id, which is also their private chat's.
pub(crate) const OWNER: i64 = 1001;
/// A stranger who found the bot.
pub(crate) const STRANGER: i64 = 2002;
/// The pairing code the shell made.
pub(crate) const CODE: &str = "k3Y_9-zz";

/// A text message as `getUpdates` gives it.
pub(crate) fn text(update: u64, chat: i64, user: i64, thread: Option<i64>, words: &str) -> Value {
    let mut message = json!({
        "message_id": update + 500,
        "date": 1_765_000_000,
        "chat": {"id": chat, "type": if chat == user { "private" } else { "supergroup" }},
        "from": {"id": user, "is_bot": false, "first_name": "Someone"},
        "text": words,
    });
    if let Some(thread) = thread {
        message["message_thread_id"] = json!(thread);
        message["is_topic_message"] = json!(true);
    }
    json!({"update_id": update, "message": message})
}

/// A pressed button as `getUpdates` gives it.
pub(crate) fn press(update: u64, user: i64, chat: i64, message: i64, data: &str) -> Value {
    json!({
        "update_id": update,
        "callback_query": {
            "id": format!("cb{update}"),
            "from": {"id": user, "is_bot": false, "first_name": "Someone"},
            "chat_instance": "x",
            "data": data,
            "message": {"message_id": message, "date": 1_765_000_000,
                        "chat": {"id": chat, "type": "private"}},
        }
    })
}

/// The Bot API calls among `effects`.
pub(crate) fn apis(effects: &[Effect]) -> Vec<&Api> {
    effects
        .iter()
        .filter_map(|effect| match effect {
            Effect::Call { api, .. } => Some(api),
            _ => None,
        })
        .collect()
}

/// The plain text of every message sent among `effects`, in order.
pub(crate) fn said(effects: &[Effect]) -> Vec<String> {
    apis(effects)
        .into_iter()
        .filter_map(|api| match api {
            Api::SendMessage { text, .. } => Some(text.plain.clone()),
            _ => None,
        })
        .collect()
}

/// A bot with its clock and the ids Telegram would hand out next.
pub(crate) struct Bot {
    pub(crate) channel: Channel,
    pub(crate) now: Now,
    pub(crate) update: u64,
    message: i64,
    thread: i64,
}

impl Bot {
    /// A bot nobody owns, at the daemon's start.
    pub(crate) fn new() -> Self {
        Self {
            channel: Channel::new(Settings::default()),
            now: Now::from_millis(1_000),
            update: 1,
            message: 9_000,
            thread: 70,
        }
    }

    /// A bot paired with [`OWNER`], every call of the pairing answered.
    pub(crate) fn paired() -> Self {
        let mut bot = Self::new();
        let code = PairingCode::try_from(CODE.to_owned()).unwrap();
        bot.feed(Input::Pair(code));
        let start = format!("/start {CODE}");
        let effects = bot.updates(vec![text(1, OWNER, OWNER, None, &start)]);
        bot.settle(effects);
        bot
    }

    /// Moves the clock on.
    pub(crate) fn wait(&mut self, by: Duration) {
        self.now = self.now.after(by);
    }

    pub(crate) fn feed(&mut self, input: Input) -> Vec<Effect> {
        let mut out = Vec::new();
        self.channel.on(self.now, input, &mut out);
        out
    }

    pub(crate) fn updates(&mut self, items: Vec<Value>) -> Vec<Effect> {
        self.feed(Input::Updates(items))
    }

    /// The owner writes `words` in a topic or the General.
    pub(crate) fn write(&mut self, thread: Option<i64>, words: &str) -> Vec<Effect> {
        self.update += 1;
        let update = text(self.update, OWNER, OWNER, thread, words);
        self.updates(vec![update])
    }

    /// `user` presses a button with `data` on `message` of the owner's chat.
    pub(crate) fn press_as(&mut self, user: i64, message: MessageId, data: &str) -> Vec<Effect> {
        self.update += 1;
        let update = press(self.update, user, OWNER, message.get(), data);
        self.updates(vec![update])
    }

    pub(crate) fn done(&mut self, call: CallId, outcome: Outcome) -> Vec<Effect> {
        self.feed(Input::Done { call, outcome })
    }

    /// Feeds [`Input::Due`] at the moment the channel named.
    pub(crate) fn due(&mut self) -> Vec<Effect> {
        let at = self.channel.next_due().expect("a due moment");
        self.now = self.now.max(at);
        self.feed(Input::Due)
    }

    /// What Telegram answers `api` with.
    fn answer(&mut self, api: &Api) -> Outcome {
        match api {
            Api::SendMessage { .. } => {
                self.message += 1;
                Outcome::Sent(MessageId::new(self.message))
            }
            Api::CreateForumTopic { .. } => {
                self.thread += 1;
                Outcome::Topic(ThreadId::new(self.thread))
            }
            _ => Outcome::Done,
        }
    }

    /// Every call among `effects`, and every call they lead to, answered as Telegram would:
    /// all the effects, the first ones and those after, in order, with the outcomes given.
    pub(crate) fn settle(&mut self, effects: Vec<Effect>) -> Vec<(Effect, Option<Outcome>)> {
        let mut seen = Vec::new();
        let mut waiting: std::collections::VecDeque<Effect> = effects.into();
        while let Some(effect) = waiting.pop_front() {
            if let Effect::Call { call, api } = &effect {
                let outcome = self.answer(api);
                let call = *call;
                seen.push((effect, Some(outcome.clone())));
                waiting.extend(self.done(call, outcome));
            } else {
                seen.push((effect, None));
            }
        }
        seen
    }

    /// The owner starts a session by writing `words` in the General: the topic is made, the
    /// session opened as `session`; what came of it, settled.
    pub(crate) fn start_session(&mut self, words: &str, session: &str) -> (ThreadId, Vec<Effect>) {
        let first = self.write(None, words);
        let made = self.settle(first);
        let (request, thread) = made
            .iter()
            .find_map(|(effect, _)| match effect {
                Effect::NewSession { request, thread } => Some((*request, *thread)),
                _ => None,
            })
            .expect("a new session asked for");
        let opened = self.open(request, session);
        let settled = self.settle(opened);
        (
            thread,
            settled.into_iter().map(|(effect, _)| effect).collect(),
        )
    }

    /// The daemon answers a new session's ask.
    pub(crate) fn open(&mut self, request: NewRequest, session: &str) -> Vec<Effect> {
        self.feed(Input::SessionOpened {
            request,
            session: SessionId::new(session.to_owned()),
        })
    }

    /// The id of the last message the harness made Telegram send.
    pub(crate) fn last_message(&self) -> MessageId {
        MessageId::new(self.message)
    }
}

/// The effects of a settled run, without the outcomes.
pub(crate) fn effects(settled: &[(Effect, Option<Outcome>)]) -> Vec<Effect> {
    settled.iter().map(|(effect, _)| effect.clone()).collect()
}
