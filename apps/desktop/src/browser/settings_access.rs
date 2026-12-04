//! Whether the agents in the window's chats reach its tools (Settings, Agents): on by default.
//! Off, a new chat is given no tools and every call of a chat's agent is refused, saying why;
//! on again, the chats that had them have them again.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(in crate::browser) enum AgentAccess {
    #[default]
    On,
    Off,
}

#[cfg(test)]
#[path = "settings_access_tests.rs"]
mod tests;
