//! Who a client's call is from, and the environment a call that may start a program sends.

use std::path::PathBuf;

use serde_json::{Value, json};

/// Who calls: the project it works in (a folder, absolute) and its name within it, if it has one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Caller {
    pub project: PathBuf,
    pub agent: Option<String>,
}

impl Caller {
    /// The caller in project `project` (the project around it, if it is a folder within one),
    /// named `agent`.
    pub fn at(project: &std::path::Path, agent: Option<String>) -> Self {
        let project = crate::projects::root_of(project);
        let project = std::path::absolute(&project).unwrap_or(project);
        Self { project, agent }
    }

    /// Its params, as every method that is a caller's takes them: `project`, and `agent`.
    pub fn params(&self) -> serde_json::Map<String, Value> {
        let mut params = serde_json::Map::new();
        params.insert("project".into(), json!(self.project.display().to_string()));
        if let Some(agent) = &self.agent {
            params.insert("agent".into(), json!(agent));
        }
        params
    }

    /// Its params and `more`.
    pub fn with(&self, more: Value) -> Value {
        let mut params = self.params();
        if let Value::Object(more) = more {
            params.extend(more);
        }
        Value::Object(params)
    }
}

/// The environment a call that may start a program sends: this process's, so a terminal the app
/// opens for the person's command line has what the person's shell had.
pub fn environment() -> serde_json::Map<String, Value> {
    (std::env::vars())
        .map(|(name, value)| (name, json!(value)))
        .collect()
}

#[cfg(test)]
#[path = "params_tests.rs"]
mod tests;
