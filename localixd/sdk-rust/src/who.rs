//! Who answers in a conversation: the agent, and what the person chose of it (its model, its mode,
//! whatever else it offers). An application keeps it as text beside the conversation, and has a new
//! one answered in by the same.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::protocol::meta::{AiLocalixHarness, AiLocalixHarnessAsHarnessPick, Key as _};
use crate::protocol::types::{
    HarnessPick, InitialSessionConfigOption, InitialSessionConfigOptionBoolean,
    InitialSessionConfigOptionId, NewSessionRequest, SessionConfigOption,
};

/// Who answers, as localixd told it. Nobody in particular by default: whom the person set.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Who {
    /// The agent's id; nothing where localixd did not say.
    agent: Option<String>,
    /// The choices, as a new conversation is asked for them.
    options: Vec<InitialSessionConfigOption>,
}

impl Who {
    /// By the text [`Who`] prints itself as; `None` for any other.
    #[must_use]
    pub fn read(text: &str) -> Option<Self> {
        serde_json::from_str(text).ok()
    }

    /// The agent's id.
    #[must_use]
    pub fn agent(&self) -> Option<&str> {
        self.agent.as_deref()
    }

    /// Whether everything chosen here holds in another, which may offer more: what was chosen may
    /// no longer be there to choose.
    #[must_use]
    pub fn holds_in(&self, other: &Self) -> bool {
        let there = |option| other.options.contains(option);
        self.agent == other.agent && self.options.iter().all(there)
    }

    /// By what localixd tells of an open conversation.
    pub(crate) fn of(
        meta: Option<BTreeMap<String, Value>>,
        options: Option<Vec<SessionConfigOption>>,
    ) -> Self {
        let agent = meta.and_then(|meta| AiLocalixHarness::get(&meta).ok()?);
        let options = options.into_iter().flatten();
        Self {
            agent: agent.map(|agent| agent.id),
            options: options.filter_map(chosen).collect(),
        }
    }

    /// Has a new conversation answered in by this one.
    pub(crate) fn ask_for(&self, ask: &mut NewSessionRequest) -> Result<(), serde_json::Error> {
        let Some(agent) = &self.agent else {
            return Ok(());
        };
        let mut meta = BTreeMap::new();
        AiLocalixHarnessAsHarnessPick::set(&mut meta, &HarnessPick::new(agent.clone()))?;
        ask.meta = Some(Some(meta));
        ask.config_options = Some(self.options.clone());
        Ok(())
    }
}

/// The text [`Who::read`] reads: for an application to keep, and for nobody to be shown.
impl std::fmt::Display for Who {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let text = serde_json::to_string(self).map_err(|_unwritten| std::fmt::Error)?;
        f.write_str(&text)
    }
}

/// What is chosen now, as it is asked for; nothing for a kind of choice this SDK does not know.
fn chosen(option: SessionConfigOption) -> Option<InitialSessionConfigOption> {
    match option {
        SessionConfigOption::Select(o) => Some(InitialSessionConfigOption::Id(
            InitialSessionConfigOptionId::new(o.config_id, o.current_value),
        )),
        SessionConfigOption::Boolean(o) => Some(InitialSessionConfigOption::Boolean(
            InitialSessionConfigOptionBoolean::new(o.config_id, o.current_value),
        )),
        SessionConfigOption::Other(_) => None,
    }
}
