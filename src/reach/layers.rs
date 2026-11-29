//! OpenCode in the app's terminals: it reads one more config file named by a variable of its
//! own (`OPENCODE_CONFIG`, ranked over the person's global config and under the project's), a
//! layer merged with the person's by server name, so their own servers stay, and that file names
//! the app's MCP server by the bare command (`llxterm mcp`), which is on the PATH of the app's
//! terminals alone. A variable the person set is left as it is.
//!
//! Gemini CLI is named no file: its only variables for a settings file of another's
//! (`GEMINI_CLI_SYSTEM_SETTINGS_PATH`, `GEMINI_CLI_SYSTEM_DEFAULTS_PATH`) take one whose folders
//! root owns and no one else may write, and it skips any other with a warning at every start.
//! Like Codex, it finds `llxterm` on the PATH.

use std::path::Path;

/// An agent's variable and the file it names: where it is kept and what it holds.
struct Layer {
    variable: &'static str,
    file: &'static str,
    contents: &'static str,
}

const LAYERS: [Layer; 1] = [Layer {
    variable: "OPENCODE_CONFIG",
    file: "opencode/opencode.json",
    contents: r#"{"mcp": {"llxterm": {"type": "local", "command": ["llxterm", "mcp"], "enabled": true}}}
"#,
}];

/// The variables for a terminal whose environment `var` reads, each with the app's file
/// written under `data`.
pub(super) fn layers(var: &dyn Fn(&str) -> Option<String>, data: &Path) -> Vec<(String, String)> {
    let free = |layer: &&Layer| var(layer.variable).is_none_or(|set| set.is_empty());
    (LAYERS.iter().filter(free))
        .filter_map(|layer| {
            let file = super::written(&data.join(layer.file), layer.contents)?;
            Some((layer.variable.to_string(), file.to_str()?.to_string()))
        })
        .collect()
}

#[cfg(test)]
#[path = "layers_tests.rs"]
mod tests;
