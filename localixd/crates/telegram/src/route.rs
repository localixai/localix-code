//! What the owner's messages do. In a session's topic, words are a prompt to its session; in
//! the General, they open a new topic and a new session that starts with them. A topic the
//! channel does not know (one the person made) gets a session of its own. `/new` opens a topic
//! and a session with no prompt, `/stop` cancels the topic's running turn, `/sessions` lists the
//! latest sessions as buttons; any other `/word` is the agent's and goes to it as words. A
//! stranger is turned away, once per private chat, and nothing of theirs reaches a session.

use localixd_contracts::ids::SessionId;

use crate::callback::{Data, Short};
use crate::channel::{Channel, Listing, Opening, Purpose, TopicFor};
use crate::ids::{ChatId, NewRequest, ThreadId};
use crate::io::{Api, BotCommand, Button, Effect, Keyboard, Note, Outcome, SessionItem};
use crate::pairing::Paired;
use crate::split::Text;
use crate::update::Message;

/// What a stranger is told, once per private chat.
pub const PRIVATE: &str = "This bot is private.";

/// What the owner is told once paired.
pub(crate) const PAIRED: &str = "Paired. Write here to start a session: each topic is one \
session. /new starts an empty one, /stop stops a turn, /sessions lists the latest.";

/// The bot's menu of commands, set once paired.
pub const COMMANDS: [BotCommand; 3] = [
    BotCommand {
        command: "new",
        description: "Start a new session in a topic of its own",
    },
    BotCommand {
        command: "stop",
        description: "Stop the running turn of this topic's session",
    },
    BotCommand {
        command: "sessions",
        description: "Open one of the latest sessions",
    },
];

/// The most strangers' chats remembered as told (S6); past it, no more are told.
const WARNED_MOST: usize = 1024;

/// The most sessions `/sessions` shows.
pub const LISTED_MOST: usize = 20;

/// The most characters of a topic's name taken from words.
const NAME_MOST: usize = 48;

/// What `/name` a text starts with, without a bot's `@name` after it.
fn command(text: &str) -> Option<&str> {
    let word = text.split_whitespace().next()?.strip_prefix('/')?;
    word.split('@').next()
}

/// A topic's name from the words that start it: their first line, cut.
pub(crate) fn topic_name(words: Option<&str>) -> String {
    let first = words
        .and_then(|words| words.lines().find(|line| !line.trim().is_empty()))
        .map_or("", str::trim);
    if first.is_empty() {
        return "New session".to_owned();
    }
    let mut name: String = first.chars().take(NAME_MOST).collect();
    if name.len() < first.len() {
        name.push('…');
    }
    name
}

impl Channel {
    /// A message in a chat once the bot is paired.
    pub(crate) fn message(&mut self, paired: Paired, message: Message, out: &mut Vec<Effect>) {
        let owner = message.user == Some(paired.user) && message.chat == paired.chat;
        if !owner {
            self.stranger(message.chat, message.private, out);
            return;
        }
        let thread = message.thread;
        match command(&message.text) {
            Some("new") => self.new_topic(None),
            Some("stop") => self.stop(thread, out),
            Some("sessions") => {
                self.listing = Some(Listing { thread });
                out.push(Effect::ListSessions);
            }
            Some("start") => self.say(thread, PAIRED),
            Some(_) | None => self.words(thread, message.text, out),
        }
    }

    /// Turns a stranger away: told once per private chat, logged once per chat.
    pub(crate) fn stranger(&mut self, chat: ChatId, private: bool, out: &mut Vec<Effect>) {
        if self.warned.len() >= WARNED_MOST || !self.warned.insert(chat) {
            return;
        }
        out.push(Effect::Note(Note::Stranger { chat }));
        if private {
            let api = Api::SendMessage {
                chat,
                thread: None,
                text: Text::plain(PRIVATE),
                keyboard: None,
            };
            self.queue(api, None);
        }
    }

    fn words(&mut self, thread: Option<ThreadId>, text: String, out: &mut Vec<Effect>) {
        let Some(thread) = thread else {
            self.new_topic(Some(text));
            return;
        };
        if let Some(session) = self.topics.get(&thread).cloned() {
            self.prompt(session, thread, text, out);
        } else if let Some(opening) = self.opening.values_mut().find(|o| o.thread == thread) {
            opening.prompts.push(text);
        } else {
            self.open_session(thread, Some(text), out);
        }
    }

    fn new_topic(&mut self, words: Option<String>) {
        if let Some(chat) = self.owner().map(|paired| paired.chat) {
            let name = topic_name(words.as_deref());
            let purpose = Purpose::Topic(TopicFor::New(words));
            self.queue(Api::CreateForumTopic { chat, name }, Some(purpose));
        }
    }

    fn open_session(&mut self, thread: ThreadId, words: Option<String>, out: &mut Vec<Effect>) {
        self.requests += 1;
        let request = NewRequest(self.requests);
        let prompts = words.into_iter().collect();
        self.opening.insert(request, Opening { thread, prompts });
        out.push(Effect::NewSession { request, thread });
    }

    /// A topic asked for is made, or could not be.
    pub(crate) fn topic_made(
        &mut self,
        target: TopicFor,
        outcome: &Outcome,
        out: &mut Vec<Effect>,
    ) {
        let reason = match outcome {
            Outcome::Topic(thread) => {
                match target {
                    TopicFor::New(words) => self.open_session(*thread, words, out),
                    TopicFor::Open(session) => {
                        self.bind(*thread, session.clone(), out);
                        out.push(Effect::Open { session });
                        self.say(Some(*thread), "Opened here.");
                    }
                }
                return;
            }
            Outcome::Failed(reason) => reason.as_str(),
            Outcome::Sent(_) | Outcome::Done | Outcome::Flood { .. } => "no topic was made",
        };
        self.say(None, &format!("Could not open a topic: {reason}"));
    }

    fn bind(&mut self, thread: ThreadId, session: SessionId, out: &mut Vec<Effect>) {
        self.topics.insert(thread, session.clone());
        self.threads.insert(session.clone(), thread);
        out.push(Effect::Topic { thread, session });
    }

    /// The session asked for is open: it is the topic's, and what was written there is its
    /// first prompt, the words joined.
    pub(crate) fn opened(
        &mut self,
        request: NewRequest,
        session: SessionId,
        out: &mut Vec<Effect>,
    ) {
        let Some(opening) = self.opening.remove(&request) else {
            return;
        };
        self.bind(opening.thread, session.clone(), out);
        if opening.prompts.is_empty() {
            self.say(Some(opening.thread), "A new session. Write here.");
        } else {
            let text = opening.prompts.join("\n\n");
            self.prompt(session, opening.thread, text, out);
        }
    }

    pub(crate) fn open_failed(&mut self, request: NewRequest, reason: &str) {
        if let Some(opening) = self.opening.remove(&request) {
            self.say(
                Some(opening.thread),
                &format!("Could not start a session: {reason}"),
            );
        }
    }

    fn prompt(
        &mut self,
        session: SessionId,
        thread: ThreadId,
        text: String,
        out: &mut Vec<Effect>,
    ) {
        out.push(Effect::Prompt {
            session: session.clone(),
            text,
        });
        if !self.turns.contains_key(&session) {
            self.begin_turn(session, thread, None);
        }
    }

    fn stop(&mut self, thread: Option<ThreadId>, out: &mut Vec<Effect>) {
        match thread.and_then(|thread| self.topics.get(&thread)).cloned() {
            Some(session) if self.turns.contains_key(&session) => {
                out.push(Effect::Cancel { session });
            }
            Some(_) => self.say(thread, "Nothing is running here."),
            None => self.say(thread, "Send /stop in a session's topic."),
        }
    }

    /// The answer to `/sessions`, as a message of buttons where it was asked.
    pub(crate) fn sessions(&mut self, items: Vec<SessionItem>) {
        let Some(Listing { thread }) = self.listing.take() else {
            return;
        };
        let Some(chat) = self.owner().map(|paired| paired.chat) else {
            return;
        };
        if items.is_empty() {
            self.say(thread, "No sessions yet.");
            return;
        }
        let rows = items
            .into_iter()
            .take(LISTED_MOST)
            .map(|item| {
                let text = topic_name(Some(&item.title));
                let short = self.shorts.keep(Short::Open {
                    session: item.session,
                    title: item.title,
                });
                let data = Data::Open { short }.encode();
                vec![Button { text, data }]
            })
            .collect();
        let api = Api::SendMessage {
            chat,
            thread,
            text: Text::plain("The latest sessions:"),
            keyboard: Some(Keyboard { rows }),
        };
        self.queue(api, None);
    }
}
