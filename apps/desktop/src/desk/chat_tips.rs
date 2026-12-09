//! What the app offers over every chat's composer, as a tip the chat says before its own while it
//! stands (`packages/ui`'s tip line): its words and the web page its one action opens. Any part
//! of the desk offers one and takes it back; each chat is told the whole list as it changes, and
//! when its page starts. Only this run's: nothing is kept.

use std::sync::Mutex;

use serde::Serialize;

use super::Desk;
use crate::kind::Told;

/// One tip the app offers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(super) struct Tip {
    pub(super) id: &'static str,
    pub(super) text: &'static str,
    pub(super) label: &'static str,
    pub(super) url: &'static str,
}

/// Localix Code for Chrome, offered once an agent's page found no Chrome to open in.
pub(super) const CHROME: Tip = Tip {
    id: "chrome",
    text: "Agents use Chrome for web pages.",
    label: "Install Localix Code for Chrome",
    url: crate::browser::CHROME_PAGE,
};

/// The tips the app offers now.
#[derive(Default)]
pub(super) struct Tips(Mutex<Vec<Tip>>);

impl Desk {
    /// `tip` offered over every chat, from now on in this run; offered already, nothing changes.
    pub(super) fn offer_tip(&self, tip: Tip) {
        {
            let mut tips = crate::lock(&self.tips.0);
            if tips.iter().any(|offered| offered.id == tip.id) {
                return;
            }
            tips.push(tip);
        }
        self.tell_tips_everywhere();
    }

    /// Tip `id` no longer offered: what it offered is done.
    pub(super) fn withdraw_tip(&self, id: &str) {
        {
            let mut tips = crate::lock(&self.tips.0);
            let before = tips.len();
            tips.retain(|tip| tip.id != id);
            if tips.len() == before {
                return;
            }
        }
        self.tell_tips_everywhere();
    }

    /// Chat `key` told the tips offered now.
    pub(super) fn tell_tips(&self, key: &str) {
        let Some((tab, kind, _)) = self.made_tab(key).filter(|(_, kind, _)| kind.companion())
        else {
            return;
        };
        let tips = serde_json::json!(*crate::lock(&self.tips.0));
        kind.told(&tab, &Told::Tips(&tips));
    }

    fn tell_tips_everywhere(&self) {
        for key in self.chat_keys() {
            self.tell_tips(&key);
        }
    }
}

#[cfg(test)]
#[path = "chat_tips_tests.rs"]
mod tests;
