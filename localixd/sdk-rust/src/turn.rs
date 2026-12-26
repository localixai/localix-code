//! What is known of a conversation's turn from what localixd tells: whether one runs, what it asks a
//! person, what the agent said, how it ended. Pure. localixd says these of every agent alike.

use crate::connection::Heard;
use crate::failed::reason;
use crate::protocol::client::{Notification, Request};
use crate::protocol::rpc::Id;
use crate::protocol::types::{
    ContentBlock, CreateElicitationRequest, IdleStateUpdate, MessageId, SessionUpdate, StateUpdate,
};

/// What came of a turn.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// It is over, and this is what the agent said last: what it said on the way to a tool is no
    /// answer.
    Said(String),
    /// It asks a person this before it goes on. The question stays in the conversation, for a client
    /// that shows it.
    Asks(String),
    /// Somebody stopped it.
    Stopped,
    /// It broke off: why.
    BrokeOff(String),
}

/// A conversation's turn, as far as it was told.
#[derive(Clone, Debug)]
pub(crate) struct Turn {
    pub(crate) chat: String,
    pub(crate) running: bool,
    /// What it waits for a person to answer, each under its request's id, the last asked last: an
    /// agent and one it works through may ask at once.
    questions: Vec<(Id, String)>,
    /// What is listened to.
    listened: Option<Listened>,
}

#[derive(Clone, Debug)]
struct Listened {
    /// The message it answers.
    message: MessageId,
    /// Whether it began: what ends before it did was another.
    begun: bool,
    /// Whether the message was not told of, as one that was sent before under its key is not: what
    /// runs next is its turn then.
    untold: bool,
    words: Words,
}

impl Turn {
    /// Of a conversation nothing was told of yet.
    pub(crate) fn of(chat: String) -> Self {
        Self {
            chat,
            running: false,
            questions: Vec::new(),
            listened: None,
        }
    }

    /// From now on the turn is listened to that answers this message, which was just taken; `told`
    /// is what was heard meanwhile. localixd tells of the message itself before what comes of it, so
    /// a turn that is over already is known, and another's is not taken for it.
    pub(crate) fn listen(
        &mut self,
        message: MessageId,
        told: impl IntoIterator<Item = Heard>,
    ) -> Option<Outcome> {
        self.listened = Some(Listened {
            message,
            begun: false,
            untold: false,
            words: Words::default(),
        });
        let mut came = None;
        for heard in told {
            came = came.or(self.hear(heard));
        }
        if let Some(listened) = self.listened.as_mut().filter(|listened| !listened.begun) {
            listened.untold = true;
            listened.begun = self.running;
        }
        came.or_else(|| self.asks())
    }

    /// What it waits for a person to answer: the last thing asked and not answered yet.
    pub(crate) fn question(&self) -> Option<&str> {
        self.questions.last().map(|(_, asked)| asked.as_str())
    }

    /// Takes in what was heard, and gives what came of the turn that is listened to, once it did.
    pub(crate) fn hear(&mut self, heard: Heard) -> Option<Outcome> {
        // An agent that this one works through asks in its place, and the turn waits for either.
        #[allow(
            unreachable_patterns,
            reason = "with the feature `all` a client is sent more"
        )]
        match heard {
            Heard::Request(Request::SessionRequestPermission(ask, reply)) => {
                self.questions.push((reply.id().clone(), ask.title));
                self.asks()
            }
            Heard::Request(Request::ElicitationCreate(ask, reply)) => {
                self.questions.push((reply.id().clone(), message(ask)));
                self.asks()
            }
            // Another client of the conversation answered it, or it is asked no more.
            Heard::Cancelled(id) => {
                self.questions.retain(|(asked, _)| *asked != id);
                None
            }
            Heard::Notification(Notification::SessionUpdate(news))
                if news.session_id == self.chat =>
            {
                self.news(news.update)
            }
            Heard::Request(_) | Heard::Notification(_) | Heard::Issue(_) => None,
        }
    }

    /// What the agent said so far in the turn that is listened to.
    #[cfg(feature = "ask")]
    pub(crate) fn said(&self) -> String {
        let listened = self.listened.as_ref();
        listened.map_or_else(String::new, |listened| listened.words.clone().all())
    }

    fn asks(&self) -> Option<Outcome> {
        self.listened.as_ref().filter(|listened| listened.begun)?;
        self.question().map(|asked| Outcome::Asks(asked.to_owned()))
    }

    fn news(&mut self, update: SessionUpdate) -> Option<Outcome> {
        let SessionUpdate::StateUpdate(state) = update else {
            if let Some(listened) = &mut self.listened {
                listened.hear(&update);
            }
            return None;
        };
        if let StateUpdate::Idle(end) = state {
            self.running = false;
            self.questions.clear();
            let ours = self.listened.take_if(|listened| listened.begun)?;
            return Some(ended(end, ours.words.all()));
        }
        self.running = true;
        if let Some(listened) = &mut self.listened {
            listened.begun |= listened.untold;
        }
        None
    }
}

impl Listened {
    fn hear(&mut self, update: &SessionUpdate) {
        let told = match update {
            SessionUpdate::UserMessage(told) => Some(&told.message_id),
            SessionUpdate::UserMessageChunk(told) => Some(&told.message_id),
            _ => None,
        };
        if told == Some(&self.message) && !self.begun {
            self.begun = true;
            self.words = Words::default();
        } else {
            self.words.hear(update);
        }
    }
}

/// How a turn ended that said `words` last.
fn ended(end: IdleStateUpdate, words: String) -> Outcome {
    let why = match end {
        IdleStateUpdate::EndTurn(_) | IdleStateUpdate::None(_) => return Outcome::Said(words),
        IdleStateUpdate::Cancelled(_) => return Outcome::Stopped,
        IdleStateUpdate::Error(told) => match told.error.flatten() {
            Some(error) => reason(&error.message, error.data.flatten().as_ref()),
            None => reason("", None),
        },
        IdleStateUpdate::MaxTokens(_) => "max tokens".to_owned(),
        IdleStateUpdate::MaxTurnRequests(_) => "max turn requests".to_owned(),
        IdleStateUpdate::Refusal(_) => "refusal".to_owned(),
        IdleStateUpdate::Other(told) => told.stop_reason.replace('_', " "),
    };
    Outcome::BrokeOff(why)
}

/// What a form or a page asks of the person.
fn message(ask: CreateElicitationRequest) -> String {
    use CreateElicitationRequest as Ask;
    match ask {
        Ask::FormElicitationSessionScope(ask) => ask.message,
        Ask::FormElicitationRequestScope(ask) => ask.message,
        Ask::UrlElicitationSessionScope(ask) => ask.message,
        Ask::UrlElicitationRequestScope(ask) => ask.message,
        Ask::OtherElicitationSessionScope(ask) => ask.message,
        Ask::OtherElicitationRequestScope(ask) => ask.message,
    }
}

/// What an agent said last, message by message. One comes whole or in pieces, and may be told whole
/// once its pieces were.
#[derive(Clone, Debug, Default)]
struct Words(Vec<(MessageId, String)>);

impl Words {
    fn hear(&mut self, update: &SessionUpdate) {
        // Only its words for the person count; what it thinks is another kind of update.
        if let SessionUpdate::AgentMessageChunk(piece) = update {
            let more = text(&piece.content);
            match self.message(&piece.message_id) {
                Some(said) => said.push_str(more),
                None => self.0.push((piece.message_id.clone(), more.to_owned())),
            }
        } else if let SessionUpdate::AgentMessage(whole) = update
            && let Some(content) = &whole.content
        {
            let all = content.iter().flatten().map(text).collect();
            match self.message(&whole.message_id) {
                Some(said) => *said = all,
                None => self.0.push((whole.message_id.clone(), all)),
            }
        } else if let SessionUpdate::ToolCallUpdate(_) = update {
            self.0.clear();
        }
    }

    fn message(&mut self, id: &MessageId) -> Option<&mut String> {
        let mut all = self.0.iter_mut();
        all.find(|(known, _)| known == id).map(|(_, said)| said)
    }

    fn all(self) -> String {
        self.0.into_iter().map(|(_, text)| text).collect()
    }
}

/// Something that was said in a dialog.
#[cfg(feature = "ask")]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Said {
    /// By the application, and not by the agent.
    pub ours: bool,
    /// Its words.
    pub text: String,
}

/// What was said, one after another: of the agent, what it said last in each turn.
#[cfg(feature = "ask")]
pub(crate) fn said_in(updates: impl IntoIterator<Item = SessionUpdate>) -> Vec<Said> {
    let mut all: Vec<Said> = Vec::new();
    let mut words = Words::default();
    let mut asked: Option<MessageId> = None;
    let flush = |all: &mut Vec<Said>, words: &mut Words| {
        let text = std::mem::take(words).all();
        if !text.trim().is_empty() {
            all.push(Said { ours: false, text });
        }
    };
    for update in updates {
        let (id, more, whole) = match &update {
            SessionUpdate::UserMessageChunk(piece) => {
                (&piece.message_id, text(&piece.content).to_owned(), false)
            }
            SessionUpdate::UserMessage(told) => {
                let Some(content) = &told.content else {
                    continue;
                };
                let words = content.iter().flatten().map(text).collect();
                (&told.message_id, words, true)
            }
            _ => {
                words.hear(&update);
                continue;
            }
        };
        flush(&mut all, &mut words);
        let same = asked.as_ref() == Some(id);
        match all.last_mut().filter(|last| same && last.ours) {
            Some(last) if whole => last.text = more,
            Some(last) => last.text.push_str(&more),
            None => all.push(Said {
                ours: true,
                text: more,
            }),
        }
        asked = Some(id.clone());
    }
    flush(&mut all, &mut words);
    all
}

fn text(block: &ContentBlock) -> &str {
    if let ContentBlock::Text(said) = block {
        &said.text
    } else {
        ""
    }
}

#[cfg(test)]
#[path = "turn_tests.rs"]
mod tests;
