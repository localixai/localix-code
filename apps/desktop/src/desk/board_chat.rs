//! A chat the window opens with something due once its page has linked: a card of the board run
//! in a new chat of the session's companion kind, beside the board in its work session, given
//! its first message (`Told::Start`); or a screen of the chat's own the person asked for from the
//! window's bar (`Told::Screen`: localixd's panel), in the session's chat or a new one. The
//! chat's agent works a card through the window's tools as the worker the message names; the
//! desk knows nothing more of it.

use crate::kind::Told;

use super::{Call, Desk};

/// What a chat is told once its page has linked: once, then forgotten.
pub(super) enum Due {
    /// The first message to send, in a new session of its own.
    Start(String),
    /// A screen of its own to show (`daemon`).
    Screen(&'static str),
}

impl Desk {
    /// A new chat of `call`'s project for a card, its first message `prompt`: its key. Run from
    /// a board shown in a work session, it joins that session.
    pub(super) fn worker_chat(&self, call: &Call, prompt: &str) -> Result<String, String> {
        let board = (crate::lock(&self.boards).get(&call.project.id)).map(|kept| kept.key.clone());
        let session = board.filter(|key| self.in_work_session(key));
        let call = Call {
            from: session.as_deref().or(call.from),
            ..*call
        };
        let key = self.new_chat(&call)?;
        self.chat_due(&key, Due::Start(prompt.to_string()));
        Ok(key)
    }

    /// Screen `screen` of chat `chat` shown, the chat the window brought to the front; with
    /// none, of a new chat of `call`'s project: its key.
    pub(super) fn chat_screen(
        &self,
        call: &Call,
        screen: &'static str,
        chat: Option<&str>,
    ) -> Result<String, String> {
        let key = match chat.filter(|key| self.made_tab(key).is_some()) {
            Some(key) => key.to_string(),
            None => self.new_chat(call)?,
        };
        self.chat_due(&key, Due::Screen(screen));
        Ok(key)
    }

    /// A new chat of the companion kind, made as `call`: its key.
    fn new_chat(&self, call: &Call) -> Result<String, String> {
        let chat = (self.made.kinds.iter())
            .find(|kind| kind.companion())
            .map(|kind| kind.about())
            .ok_or("there is no chat kind")?;
        let made = (self.made(call, chat, &serde_json::json!({})))
            .map_err(|failure| failure.message().to_string())?;
        // A made tab's report starts with its key.
        let key = (made.report.split_whitespace().next()).ok_or("the chat opened with no key")?;
        Ok(key.to_string())
    }

    /// `due` kept for chat `key`, and told at once when its page has linked already.
    fn chat_due(&self, key: &str, due: Due) {
        crate::lock(&self.chats.1).insert(key.to_string(), due);
        self.chat_start(key);
    }

    /// Chat `key` told what it waits for, once its page has linked: once.
    pub(super) fn chat_start(&self, key: &str) {
        // Linked: it follows its project's Git from its page's `ready` on.
        if self.chat_repo(key).is_none() {
            return;
        }
        let Some(due) = crate::lock(&self.chats.1).remove(key) else {
            return;
        };
        if let Some((tab, kind, _)) = self.made_tab(key) {
            let told = match &due {
                Due::Start(prompt) => Told::Start(prompt),
                Due::Screen(screen) => Told::Screen(screen),
            };
            kind.told(&tab, &told);
        }
    }
}

#[cfg(test)]
#[path = "board_chat_tests.rs"]
mod tests;
