//! A card of the board run in a chat: a new chat of the session's companion kind, beside the
//! board in its work session, given its first message once its page has linked (`Told::Start`).
//! The chat's agent works the card through the window's tools as the worker the message names;
//! the desk knows nothing more of it.

use crate::kind::Told;

use super::{Call, Desk};

impl Desk {
    /// A new chat of `call`'s project for a card, its first message `prompt`: its key. Run from
    /// a board shown in a work session, it joins that session.
    pub(super) fn worker_chat(&self, call: &Call, prompt: &str) -> Result<String, String> {
        let chat = (self.made.kinds.iter())
            .find(|kind| kind.companion())
            .map(|kind| kind.about())
            .ok_or("there is no chat to run a card in")?;
        let board = (crate::lock(&self.boards).get(&call.project.id)).map(|kept| kept.key.clone());
        let session = board.filter(|key| self.in_work_session(key));
        let call = Call {
            from: session.as_deref().or(call.from),
            ..*call
        };
        let made = (self.made(&call, chat, &serde_json::json!({})))
            .map_err(|failure| failure.message().to_string())?;
        // A made tab's report starts with its key.
        let key = (made.report.split_whitespace().next())
            .ok_or("the chat opened with no key")?
            .to_string();
        crate::lock(&self.chats.1).insert(key.clone(), prompt.to_string());
        // Its page may have linked already.
        self.chat_start(&key);
        Ok(key)
    }

    /// Chat `key` given the first message it waits to send, once its page has linked: once.
    pub(super) fn chat_start(&self, key: &str) {
        // Linked: it follows its project's Git from its page's `ready` on.
        if self.chat_repo(key).is_none() {
            return;
        }
        let Some(prompt) = crate::lock(&self.chats.1).remove(key) else {
            return;
        };
        if let Some((tab, kind, _)) = self.made_tab(key) {
            kind.told(&tab, &Told::Start(&prompt));
        }
    }
}

#[cfg(test)]
#[path = "board_chat_tests.rs"]
mod tests;
