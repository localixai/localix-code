//! What is open in Localix Code's window in front: the folder and the agent the window over other apps goes by.

use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// As the main page tells it (`open-now.ts`).
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
pub(crate) struct Now {
    /// The open chat's own folder; none, no project of this computer is open.
    project: Option<String>,
    harness: Option<String>,
    /// What a session starts with to be the same agent: the page's words, which go back to a page as they came.
    #[serde(default)]
    options: Vec<Value>,
    /// The open chat; none, there is none.
    session: Option<String>,
}

/// As the window's page is told it.
#[derive(Clone, Debug, Serialize)]
pub(super) struct Told {
    project: Option<String>,
    folder: String,
    harness: Option<String>,
    options: Vec<Value>,
    session: Option<String>,
}

impl Now {
    /// `none`: the folder where no project is open, or the one that was is gone.
    pub(super) fn told(&self, none: &Path) -> Told {
        let project = self.project.clone().filter(|at| Path::new(at).is_dir());
        Told {
            folder: project
                .clone()
                .unwrap_or_else(|| none.to_string_lossy().into_owned()),
            project,
            harness: self.harness.clone(),
            options: self.options.clone(),
            session: self.session.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use serde_json::{from_value, json, to_value};

    use super::Now;

    #[test]
    fn a_project_that_is_gone_is_none_and_there_is_always_a_folder() {
        let now = json!({"project": "/no/such/folder", "harness": "codex-acp", "options": [{"option": "model", "value": "x"}], "session": "s1"});
        let now = from_value::<Now>(now).unwrap_or_default();
        let told = to_value(now.told(Path::new("/tmp/none"))).unwrap_or_default();
        assert_eq!(
            told,
            json!({
                "project": null, "folder": "/tmp/none", "harness": "codex-acp",
                "options": [{"option": "model", "value": "x"}], "session": "s1",
            })
        );
        let here = Now {
            project: Some("/".to_owned()),
            ..Now::default()
        };
        let told = to_value(here.told(Path::new("/tmp/none"))).unwrap_or_default();
        assert_eq!(
            (&told["project"], &told["folder"]),
            (&json!("/"), &json!("/"))
        );
        assert_eq!(told["session"], json!(null), "said, though there is none");
    }
}
