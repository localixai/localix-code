//! One bot's channel as a machine: feed it inputs with their moments, do the effects it names,
//! and feed [`Input::Due`] at [`Channel::next_due`]. This file holds its state, the pairing,
//! the poll and the due moments; what a call's end does is in `outcome.rs`, what a message or a
//! press does in `route.rs` and `press.rs`, a turn drawn in `turn.rs`.

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::ids::SessionId;
use localixd_contracts::time::Now;

use crate::callback::Shorts;
use crate::ids::{CallId, ChatId, MessageId, NewRequest, PairingCode, ThreadId};
use crate::io::{Api, Effect, Input, Note, PairingState, Settings};
use crate::outbox::Outbox;
use crate::pairing::{Paired, Pairing, Waiting};
use crate::split::Text;
use crate::turn::Turn;
use crate::update::{UpdateKind, decode, update_id};

/// Where the long poll stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Poll {
    /// None out: the bot is nobody's and waits for nobody.
    Off,
    /// One out; its answer asks the next.
    Out,
    /// The last failed; asked again at this moment.
    RetryAt(Now),
}

/// What a call the channel made was for, to act on its outcome.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Purpose {
    /// A turn's status message, first sent.
    Status(SessionId),
    /// A turn's status message, drawn again.
    Edit(SessionId),
    /// A topic, and what it is for.
    Topic(TopicFor),
    /// A permission request's message, under its short id.
    Ask(u32),
}

/// What a topic being made is for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum TopicFor {
    /// A new session, with the words that start it if any.
    New(Option<String>),
    /// A session chosen from `/sessions`.
    Open(SessionId),
}

/// A new session asked for in a topic, with what the person wrote there meanwhile.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Opening {
    pub(crate) thread: ThreadId,
    pub(crate) prompts: Vec<String>,
}

/// Where a `/sessions` was asked: a topic or the General.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Listing {
    pub(crate) thread: Option<ThreadId>,
}

/// One bot's channel.
#[derive(Debug)]
pub struct Channel {
    pub(crate) settings: Settings,
    pub(crate) pairing: Pairing,
    offset: Option<u64>,
    poll: Poll,
    calls: u64,
    pub(crate) requests: u64,
    pub(crate) outbox: Outbox,
    pub(crate) purposes: BTreeMap<CallId, Purpose>,
    pub(crate) topics: BTreeMap<ThreadId, SessionId>,
    pub(crate) threads: BTreeMap<SessionId, ThreadId>,
    pub(crate) opening: BTreeMap<NewRequest, Opening>,
    pub(crate) turns: BTreeMap<SessionId, Turn>,
    pub(crate) shorts: Shorts,
    pub(crate) warned: BTreeSet<ChatId>,
    /// Where `/sessions` was asked, while its answer is awaited.
    pub(crate) listing: Option<Listing>,
}

impl Channel {
    /// A bot nobody owns yet: [`Input::Pair`] starts its pairing.
    #[must_use]
    pub fn new(settings: Settings) -> Self {
        Self {
            settings,
            pairing: Pairing::Unpaired,
            offset: None,
            poll: Poll::Off,
            calls: 0,
            requests: 0,
            outbox: Outbox::default(),
            purposes: BTreeMap::new(),
            topics: BTreeMap::new(),
            threads: BTreeMap::new(),
            opening: BTreeMap::new(),
            turns: BTreeMap::new(),
            shorts: Shorts::default(),
            warned: BTreeSet::new(),
            listing: None,
        }
    }

    /// A bot paired before, with the topics its sessions had ([`Effect::Topic`]).
    #[must_use]
    pub fn paired(
        settings: Settings,
        paired: Paired,
        topics: impl IntoIterator<Item = (ThreadId, SessionId)>,
    ) -> Self {
        let mut channel = Self::new(settings);
        channel.pairing = Pairing::Paired(paired);
        for (thread, session) in topics {
            channel.threads.insert(session.clone(), thread);
            channel.topics.insert(thread, session);
        }
        channel
    }

    /// The first poll, for a paired bot; nothing otherwise.
    pub fn start(&mut self, out: &mut Vec<Effect>) {
        self.ensure_poll(out);
    }

    /// Who the bot is paired with, once it is.
    #[must_use]
    pub fn owner(&self) -> Option<Paired> {
        match &self.pairing {
            Pairing::Paired(paired) => Some(*paired),
            Pairing::Unpaired | Pairing::Waiting(_) => None,
        }
    }

    /// One input at `now`; what it asks for is appended to `out`, in order.
    pub fn on(&mut self, now: Now, input: Input, out: &mut Vec<Effect>) {
        match input {
            Input::Pair(code) => self.pair(now, code, out),
            Input::Updates(items) => self.updates(now, &items, out),
            Input::PollFailed => self.poll = Poll::RetryAt(now.after(self.settings.poll_retry)),
            Input::Done { call, outcome } => self.done(now, call, &outcome, out),
            Input::SessionOpened { request, session } => self.opened(request, session, out),
            Input::SessionFailed { request, reason } => self.open_failed(request, &reason),
            Input::Sessions(items) => self.sessions(items),
            Input::Agent { session, event } => self.agent(session, event),
            Input::Due => self.due(now, out),
        }
        self.outbox.flush(now, out);
    }

    /// The next moment the channel must be told [`Input::Due`]: the code's end, a poll again, a
    /// hold's end, a status drawn again; `None` when nothing waits. One moment, never a period
    /// (E5).
    #[must_use]
    pub fn next_due(&self) -> Option<Now> {
        let pairing = match &self.pairing {
            Pairing::Waiting(waiting) => Some(waiting.until()),
            Pairing::Unpaired | Pairing::Paired(_) => None,
        };
        let poll = match self.poll {
            Poll::RetryAt(at) => Some(at),
            Poll::Off | Poll::Out => None,
        };
        let gap = self.settings.edit_gap;
        let edits = self.turns.values().filter_map(|turn| turn.edit_at(gap));
        [pairing, poll, self.outbox.next_due()]
            .into_iter()
            .flatten()
            .chain(edits)
            .min()
    }

    fn pair(&mut self, now: Now, code: PairingCode, out: &mut Vec<Effect>) {
        if let Pairing::Paired(_) = self.pairing {
            return;
        }
        let waiting = Waiting::new(code, now.after(self.settings.pairing));
        out.push(Effect::State(PairingState::Waiting {
            until: waiting.until(),
        }));
        self.pairing = Pairing::Waiting(waiting);
        self.ensure_poll(out);
    }

    fn ensure_poll(&mut self, out: &mut Vec<Effect>) {
        let listening = !matches!(self.pairing, Pairing::Unpaired);
        if listening && self.poll != Poll::Out {
            out.push(Effect::Poll {
                offset: self.offset,
            });
            self.poll = Poll::Out;
        }
    }

    fn updates(&mut self, now: Now, items: &[serde_json::Value], out: &mut Vec<Effect>) {
        self.poll = Poll::Off;
        for item in items {
            let id = update_id(item);
            if let Some(id) = id {
                let next = id.saturating_add(1);
                self.offset = Some(self.offset.map_or(next, |offset| offset.max(next)));
            }
            let Ok(update) = decode(item) else {
                out.push(Effect::Note(Note::Undecodable { update: id }));
                continue;
            };
            match (&self.pairing, update.kind) {
                (Pairing::Waiting(waiting), UpdateKind::Message(message)) => {
                    if let Some(paired) = waiting.pair(&message, now) {
                        self.paired_now(paired, out);
                    }
                }
                (Pairing::Paired(paired), UpdateKind::Message(message)) => {
                    let paired = *paired;
                    self.message(paired, message, out);
                }
                (Pairing::Paired(paired), UpdateKind::Callback(callback)) => {
                    let paired = *paired;
                    self.press(paired, callback, out);
                }
                (Pairing::Unpaired | Pairing::Waiting(_), UpdateKind::Callback(_))
                | (Pairing::Unpaired, UpdateKind::Message(_))
                | (_, UpdateKind::Other) => {}
            }
        }
        self.ensure_poll(out);
    }

    fn paired_now(&mut self, paired: Paired, out: &mut Vec<Effect>) {
        self.pairing = Pairing::Paired(paired);
        out.push(Effect::State(PairingState::Paired {
            user: paired.user,
            chat: paired.chat,
        }));
        let commands = crate::route::COMMANDS.to_vec();
        self.queue(Api::SetMyCommands { commands }, None);
        self.say(None, crate::route::PAIRED);
    }

    fn due(&mut self, now: Now, out: &mut Vec<Effect>) {
        if let Pairing::Waiting(waiting) = &self.pairing
            && waiting.expired(now)
        {
            self.pairing = Pairing::Unpaired;
            out.push(Effect::State(PairingState::Expired));
        }
        if let Poll::RetryAt(at) = self.poll
            && at <= now
        {
            self.poll = Poll::Off;
            self.ensure_poll(out);
        }
        self.redraw(now);
    }

    pub(crate) fn next_call(&mut self) -> CallId {
        self.calls += 1;
        CallId(self.calls)
    }

    /// Queues a chat call, remembering what it is for.
    pub(crate) fn queue(&mut self, api: Api, purpose: Option<Purpose>) -> CallId {
        let call = self.next_call();
        if let Some(purpose) = purpose {
            self.purposes.insert(call, purpose);
        }
        self.outbox.push(call, api);
        call
    }

    /// Plain words to the owner, in a topic or the General.
    pub(crate) fn say(&mut self, thread: Option<ThreadId>, words: &str) {
        if let Some(chat) = self.owner().map(|paired| paired.chat) {
            let text = Text::plain(words);
            let api = Api::SendMessage {
                chat,
                thread,
                text,
                keyboard: None,
            };
            self.queue(api, None);
        }
    }

    pub(crate) fn delete(&mut self, message: MessageId) {
        if let Some(chat) = self.owner().map(|paired| paired.chat) {
            self.queue(Api::DeleteMessage { chat, message }, None);
        }
    }
}
