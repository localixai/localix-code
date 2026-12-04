//! The window's tools for the agent in a chat: the desk holds the port through which a chat's
//! tab is granted them (`Agents`, which the server implements over its MCP server), and the
//! owner a chat's agent works as. Its calls are the window tool's like any other's; what it
//! opens is its chat's, and lands beside the chat.

use std::path::Path;
use std::sync::Arc;

use crate::kind::Access;
use crate::projects::Project;

use super::Desk;

/// What grants a chat's agent the window's tools, and takes them back.
pub trait Agents: Send + Sync {
    /// The access of chat `chat` (its tab's key) in the project at `project`; none when the
    /// tools are not served.
    fn grant(&self, chat: &str, project: &Path) -> Option<Access>;
    /// Chat `chat`'s access taken back: its tab closed.
    fn revoke(&self, chat: &str);
}

/// The name a chat's agent has in its project: its tabs and notes are its chat's.
pub fn chat_agent(chat: &str) -> String {
    format!("chat-{chat}")
}

impl Desk {
    /// The window's tools served to chats' agents through `agents`, from now on.
    pub fn serve_agents(&self, agents: Arc<dyn Agents>) {
        let _ = self.agents.set(agents);
    }

    /// The owner chat `chat`'s agent works as in `project`.
    pub fn chat_owner(project: &Project, chat: &str) -> String {
        crate::projects::owner(project, Some(&chat_agent(chat)))
    }

    /// Chat `chat`'s access to the window's tools, granted now.
    pub(super) fn agent_access(&self, chat: &str, folder: &Path) -> Option<Access> {
        self.agents.get()?.grant(chat, folder)
    }

    /// Chat `chat`'s access taken back.
    pub(super) fn agent_gone(&self, chat: &str) {
        if let Some(agents) = self.agents.get() {
            agents.revoke(chat);
        }
    }
}
