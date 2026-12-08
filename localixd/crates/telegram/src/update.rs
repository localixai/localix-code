//! Telegram's updates read into what the channel uses (api-parse-dont-validate): one item of
//! `getUpdates`' `result` becomes a text message, a pressed button or nothing the channel acts
//! on. Unknown fields are Telegram's to add and are passed over; a field the channel needs that
//! is missing or of another type makes the item undecodable, never a guess.

use serde::Deserialize;

use crate::ids::{CallbackId, ChatId, MessageId, ThreadId, UserId};

/// Why an update could not be read.
#[derive(Debug, thiserror::Error)]
#[error("an update Telegram sent could not be read")]
pub struct DecodeError(#[source] serde_json::Error);

/// One update, by its number (`update_id`), which the next poll's offset follows.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Update {
    /// `update_id`: the next poll asks from this plus one.
    pub id: u64,
    /// What it is.
    pub kind: UpdateKind,
}

/// What an update is, of what the channel acts on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UpdateKind {
    /// A new message with text.
    Message(Message),
    /// A pressed inline button.
    Callback(Callback),
    /// Anything else: an edit, a photo, a member change. Passed over.
    Other,
}

/// A text message.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Message {
    /// Its id in its chat.
    pub id: MessageId,
    /// The chat it is in.
    pub chat: ChatId,
    /// Whether that chat is a private one (a person and the bot).
    pub private: bool,
    /// Who wrote it; a channel's post has no one.
    pub user: Option<UserId>,
    /// The topic it is in; `None` is the chat's General.
    pub thread: Option<ThreadId>,
    /// What it says.
    pub text: String,
}

/// A pressed inline button.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Callback {
    /// The query to answer.
    pub id: CallbackId,
    /// Who pressed.
    pub user: UserId,
    /// The button's `callback_data`.
    pub data: Option<String>,
    /// The message the button is on, when Telegram still has it.
    pub message: Option<(ChatId, MessageId)>,
}

/// The number of an update whatever else it holds, so an unreadable one is still passed by.
#[must_use]
pub fn update_id(value: &serde_json::Value) -> Option<u64> {
    value.get("update_id").and_then(serde_json::Value::as_u64)
}

/// One item of `getUpdates`' `result`.
///
/// # Errors
///
/// [`DecodeError`] when the item is not an update or a field the channel reads is not what the
/// Bot API says it is.
pub fn decode(value: &serde_json::Value) -> Result<Update, DecodeError> {
    let raw = RawUpdate::deserialize(value).map_err(DecodeError)?;
    let kind = match (raw.message, raw.callback_query) {
        (Some(message), _) => message.read(),
        (None, Some(callback)) => UpdateKind::Callback(callback.read()),
        (None, None) => UpdateKind::Other,
    };
    Ok(Update {
        id: raw.update_id,
        kind,
    })
}

#[derive(Deserialize)]
struct RawUpdate {
    update_id: u64,
    message: Option<RawMessage>,
    callback_query: Option<RawCallback>,
}

#[derive(Deserialize)]
struct RawChat {
    id: i64,
    #[serde(rename = "type")]
    kind: String,
}

#[derive(Deserialize)]
struct RawUser {
    id: i64,
}

#[derive(Deserialize)]
struct RawMessage {
    message_id: i64,
    chat: RawChat,
    from: Option<RawUser>,
    message_thread_id: Option<i64>,
    text: Option<String>,
}

impl RawMessage {
    fn read(self) -> UpdateKind {
        let Some(text) = self.text else {
            return UpdateKind::Other;
        };
        UpdateKind::Message(Message {
            id: MessageId::new(self.message_id),
            chat: ChatId::new(self.chat.id),
            private: self.chat.kind == "private",
            user: self.from.map(|user| UserId::new(user.id)),
            thread: self.message_thread_id.map(ThreadId::new),
            text,
        })
    }
}

#[derive(Deserialize)]
struct RawCallback {
    id: String,
    from: RawUser,
    data: Option<String>,
    message: Option<RawCallbackMessage>,
}

#[derive(Deserialize)]
struct RawCallbackMessage {
    message_id: i64,
    chat: RawChat,
}

impl RawCallback {
    fn read(self) -> Callback {
        Callback {
            id: CallbackId::new(self.id),
            user: UserId::new(self.from.id),
            data: self.data,
            message: self.message.map(|message| {
                (
                    ChatId::new(message.chat.id),
                    MessageId::new(message.message_id),
                )
            }),
        }
    }
}
