//! Which coding agent each terminal runs in front, as the window knows it: the side marks a
//! terminal by its agent's picture. Told as the program in front changes; nothing is kept.

use std::collections::HashMap;
use std::sync::Mutex;

/// The program in front in each terminal, by key, when it is a coding agent (its id).
#[derive(Default)]
pub(super) struct Fronts(Mutex<HashMap<String, &'static str>>);

impl Fronts {
    /// Terminal `key` runs `program` in front now (none: nothing known); whether its agent
    /// changed.
    pub(super) fn runs(&self, key: &str, program: Option<&str>) -> bool {
        let agent = program
            .and_then(super::agents::of_command)
            .map(|agent| agent.id);
        let mut runs = crate::lock(&self.0);
        let before = match agent {
            Some(agent) => runs.insert(key.to_string(), agent),
            None => runs.remove(key),
        };
        drop(runs);
        before != agent
    }

    /// The coding agent terminal `key` runs in front, if it is known.
    pub(super) fn agent(&self, key: &str) -> Option<&'static str> {
        crate::lock(&self.0).get(key).copied()
    }
}

#[cfg(test)]
#[path = "fronts_tests.rs"]
mod tests;
