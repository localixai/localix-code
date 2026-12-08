//! What the agent's side draws in a session's topic, and what the owner's presses answer.
//! A turn gets one status message and, at its end, its answer; a permission request gets a
//! message with one button per option the agent offers. A press from the owner answers the
//! request once (the agent hears it, the button's spinner stops, the message says what was
//! chosen); a press from anyone else, or a second press, reaches nothing but its own answer.

use localixd_contracts::ids::SessionId;

use crate::callback::{Ask, Asked, Data, Short};
use crate::channel::{Channel, Purpose, TopicFor};
use crate::ids::{CallbackId, MessageId, ThreadId};
use crate::io::{AgentEvent, Api, Button, Effect, Keyboard, OptionKind, Permission, TurnEnd};
use crate::pairing::Paired;
use crate::route::{PRIVATE, topic_name};
use crate::split::Text;
use crate::turn::{Status, Turn};
use crate::update::Callback;

/// What a press of a button the channel no longer knows says.
pub const EXPIRED: &str = "This button has expired.";

/// The most options of a request shown as buttons (S6).
pub const OPTIONS_MOST: usize = 8;

/// The most characters of a button's words.
const BUTTON_MOST: usize = 48;

/// The most characters of a request's title in its message.
const TITLE_MOST: usize = 1000;

fn cut(words: &str, most: usize) -> String {
    let mut kept: String = words.chars().take(most).collect();
    if kept.len() < words.len() {
        kept.push('…');
    }
    kept
}

/// A permission request's message: what is asked, and what became of it.
fn ask_text(title: &str, state: &Asked) -> Text {
    let after = match state {
        Asked::Open => String::new(),
        Asked::Chosen(name) => format!("\nChosen: {name}"),
        Asked::Closed => "\nNo longer asked.".to_owned(),
    };
    let words = format!("{}{after}", cut(title, TITLE_MOST));
    let mut text = Text::plain(&words);
    text.html = format!("<b>Permission</b>\n{}", text.html);
    text.plain = format!("Permission\n{}", text.plain);
    text
}

impl Channel {
    /// What the agent did in a session drawn here; a session with no topic is not drawn.
    pub(crate) fn agent(&mut self, session: SessionId, event: AgentEvent) {
        let Some(&thread) = self.threads.get(&session) else {
            return;
        };
        if self.owner().is_none() {
            return;
        }
        match event {
            AgentEvent::Permission(permission) => self.ask(session, thread, permission),
            AgentEvent::TurnEnded(end) => self.end_turn(&session, thread, &end),
            AgentEvent::Text(_)
            | AgentEvent::ToolStarted { .. }
            | AgentEvent::ToolEnded { .. }
            | AgentEvent::Plan(_) => match self.turns.get_mut(&session) {
                Some(turn) => turn.apply(event),
                None => self.begin_turn(session, thread, Some(event)),
            },
        }
    }

    /// A turn starts: its status is sent now, drawn with what it has so far.
    pub(crate) fn begin_turn(
        &mut self,
        session: SessionId,
        thread: ThreadId,
        first: Option<AgentEvent>,
    ) {
        let Some(chat) = self.owner().map(|paired| paired.chat) else {
            return;
        };
        let call = self.next_call();
        let mut turn = Turn::new(call);
        if let Some(event) = first {
            turn.apply(event);
        }
        turn.dirty = false;
        let api = Api::SendMessage {
            chat,
            thread: Some(thread),
            text: turn.draw(self.settings.tool_lines),
            keyboard: None,
        };
        self.purposes.insert(call, Purpose::Status(session.clone()));
        self.outbox.push(call, api);
        self.turns.insert(session, turn);
    }

    fn end_turn(&mut self, session: &SessionId, thread: ThreadId, end: &TurnEnd) {
        let asks: Vec<(String, Option<MessageId>)> = self
            .shorts
            .open_asks(session)
            .map(|ask| {
                ask.state = Asked::Closed;
                (ask.title.clone(), ask.message)
            })
            .collect();
        for (title, message) in asks {
            if let Some(message) = message {
                self.edit_ask(message, &title, &Asked::Closed);
            }
        }
        let Some(turn) = self.turns.remove(session) else {
            if let TurnEnd::Failed(reason) = end {
                self.say(Some(thread), &format!("The turn failed: {reason}"));
            }
            return;
        };
        if let Status::Shown { message, .. } = turn.status {
            self.delete(message);
        }
        for text in turn.answer(end) {
            self.send(thread, text, None);
        }
    }

    fn send(
        &mut self,
        thread: ThreadId,
        text: Text,
        keyboard: Option<Keyboard>,
    ) -> Option<crate::ids::CallId> {
        let chat = self.owner()?.chat;
        let api = Api::SendMessage {
            chat,
            thread: Some(thread),
            text,
            keyboard,
        };
        Some(self.queue(api, None))
    }

    fn edit_ask(&mut self, message: MessageId, title: &str, state: &Asked) {
        if let Some(chat) = self.owner().map(|paired| paired.chat) {
            let text = ask_text(title, state);
            let api = Api::EditMessage {
                chat,
                message,
                text,
                keyboard: None,
            };
            self.queue(api, None);
        }
    }

    /// A permission request shown with a button per option: the allowing ones in the first
    /// row, the refusing ones in the second.
    fn ask(&mut self, session: SessionId, thread: ThreadId, permission: Permission) {
        let options: Vec<_> = permission.options.into_iter().take(OPTIONS_MOST).collect();
        let short = self.shorts.keep(Short::Ask(Ask {
            session,
            request: permission.request,
            title: permission.title.clone(),
            options: options
                .iter()
                .map(|o| (o.id.clone(), o.name.clone()))
                .collect(),
            message: None,
            state: Asked::Open,
        }));
        let mut allow = Vec::new();
        let mut reject = Vec::new();
        for (index, option) in (0_u8..).zip(&options) {
            let button = Button {
                text: cut(&option.name, BUTTON_MOST),
                data: Data::Choose { short, index }.encode(),
            };
            match option.kind {
                OptionKind::AllowOnce | OptionKind::AllowAlways => allow.push(button),
                OptionKind::RejectOnce | OptionKind::RejectAlways => reject.push(button),
            }
        }
        let rows = [allow, reject]
            .into_iter()
            .filter(|row| !row.is_empty())
            .collect();
        let text = ask_text(&permission.title, &Asked::Open);
        if let Some(call) = self.send(thread, text, Some(Keyboard { rows })) {
            self.purposes.insert(call, Purpose::Ask(short));
        }
    }

    /// A press of a button in a chat once the bot is paired.
    pub(crate) fn press(&mut self, paired: Paired, callback: Callback, out: &mut Vec<Effect>) {
        let in_chat = callback.message.is_none_or(|(chat, _)| chat == paired.chat);
        if callback.user != paired.user || !in_chat {
            if let Some((chat, _)) = callback.message {
                self.stranger(chat, false, out);
            }
            self.answer_press(callback.id, Some(PRIVATE), out);
            return;
        }
        let pressed = callback.message.map(|(_, message)| message);
        let words = match callback.data.as_deref().and_then(Data::parse) {
            Some(Data::Choose { short, index }) => self.choose(short, index, pressed, out),
            Some(Data::Open { short }) => self.open(short),
            None => Some(EXPIRED),
        };
        self.answer_press(callback.id, words, out);
    }

    /// The owner chose option `index` of a request: `None` when that answered it or it was
    /// answered before, else what to tell them.
    fn choose(
        &mut self,
        short: u32,
        index: u8,
        pressed: Option<MessageId>,
        out: &mut Vec<Effect>,
    ) -> Option<&'static str> {
        let Some(Short::Ask(ask)) = self.shorts.get_mut(short) else {
            return Some(EXPIRED);
        };
        if ask.state != Asked::Open {
            return None;
        }
        let Some((option, name)) = ask.options.get(usize::from(index)).cloned() else {
            return Some(EXPIRED);
        };
        ask.state = Asked::Chosen(name);
        out.push(Effect::Answer {
            session: ask.session.clone(),
            request: ask.request.clone(),
            option,
        });
        let (title, state, message) = (
            ask.title.clone(),
            ask.state.clone(),
            pressed.or(ask.message),
        );
        if let Some(message) = message {
            self.edit_ask(message, &title, &state);
        }
        None
    }

    /// The owner chose a session to open: a topic is made for it unless it has one.
    fn open(&mut self, short: u32) -> Option<&'static str> {
        let Some(Short::Open { session, title }) = self.shorts.get(short).cloned() else {
            return Some(EXPIRED);
        };
        if self.threads.contains_key(&session) {
            return Some("It has its topic already.");
        }
        let chat = self.owner()?.chat;
        let name = topic_name(Some(&title));
        let purpose = Purpose::Topic(TopicFor::Open(session));
        self.queue(Api::CreateForumTopic { chat, name }, Some(purpose));
        None
    }

    /// Every press is answered at once, ahead of the chat's queue: Telegram shows a spinner
    /// until it is.
    fn answer_press(&mut self, callback: CallbackId, words: Option<&str>, out: &mut Vec<Effect>) {
        let call = self.next_call();
        let api = Api::AnswerCallbackQuery {
            callback,
            text: words.map(str::to_owned),
        };
        out.push(Effect::Call { call, api });
    }
}
