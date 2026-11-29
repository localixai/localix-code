//! `llxterm hook permission`: Claude Code's `PermissionRequest` hook, which the plugin runs while
//! the agent's own dialog is open in the terminal. It hands the request to the app
//! (`permission/ask`), which holds it in the Event Center until the person answers there or it is
//! settled another way, and prints the person's decision as the hook's output. It never starts
//! the app. Whatever it does not know (no terminal of the app's, no app, a request it cannot
//! read, a tool whose permission is an answer of its own, an answer that is neither yes nor no)
//! it prints as `{}` and exits 0, so "don't know" never becomes "no": the dialog in the terminal
//! decides.

use std::io::Read as _;

use serde_json::{Value, json};

use super::{OK, call::usage};
use crate::client::{Start, ask};
use crate::out::say;

/// The most of a request read from stdin; a longer one is not known.
const MOST: u64 = 1 << 20;

/// What the agent is told when the person says no.
const DENIED: &str = "The person denied this in Localix Terminal's Event Center.";

/// Tools whose permission carries an answer of its own (a question's choices, a plan's approval):
/// a bare allow would answer nothing, so the terminal's dialog takes them.
const ANSWERED_THERE: &[&str] = &["AskUserQuestion", "ExitPlanMode"];

/// `hook permission`: the decision printed, or `{}`; always 0 but for a wrong command line.
pub(super) fn run(args: &[String]) -> u8 {
    if !matches!(args, [what] if what == "permission") {
        return usage("hook takes one event: `llxterm hook permission`");
    }
    let pane = std::env::var("LLXTERM_PANE").ok();
    let mut input = String::new();
    // Read only in a terminal of the app's: elsewhere nothing is asked, and nothing waits.
    if pane.as_deref().is_some_and(|pane| !pane.is_empty()) {
        let read = std::io::stdin().take(MOST + 1).read_to_string(&mut input);
        if read.is_err() {
            input.clear();
        }
    }
    let asked = |params: &Value| {
        (ask(Start::Never, "permission/ask", params).ok()).map(|answer| answer.value)
    };
    say(&decided(&input, pane.as_deref(), &asked));
    OK
}

/// The hook's output for the request `input` from terminal `pane`, the app asked through
/// `asked` (none: it could not be reached).
pub(super) fn decided(
    input: &str,
    pane: Option<&str>,
    asked: &dyn Fn(&Value) -> Option<Value>,
) -> String {
    let unknown = || "{}".to_string();
    let Some(pane) = pane.filter(|pane| !pane.is_empty()) else {
        return unknown();
    };
    if input.len() as u64 > MOST {
        return unknown();
    }
    let Ok(request) = serde_json::from_str::<Value>(input) else {
        return unknown();
    };
    let Some(tool) = request.get("tool_name").and_then(Value::as_str) else {
        return unknown();
    };
    if ANSWERED_THERE.contains(&tool) {
        return unknown();
    }
    let rule = offered(request.get("permission_suggestions"));
    let params = json!({
        "pane": pane,
        "tool": tool,
        "input": request.get("tool_input").cloned().unwrap_or_else(|| json!({})),
        "always": rule.is_some(),
    });
    let Some(answer) = asked(&params) else {
        return unknown();
    };
    let decision = match (answer.get("choice").and_then(Value::as_str), rule) {
        (Some("allow"), _) => json!({"behavior": "allow"}),
        (Some("always"), Some(rule)) => json!({"behavior": "allow", "updatedPermissions": [rule]}),
        (Some("always"), None) => json!({"behavior": "allow"}),
        (Some("deny"), _) => json!({"behavior": "deny", "message": DENIED}),
        _ => return unknown(),
    };
    json!({"hookSpecificOutput": {"hookEventName": "PermissionRequest", "decision": decision}})
        .to_string()
}

/// The rule the agent offers for allowing this from now on: its first suggestion that adds rules
/// that allow, echoed as it came (where it is kept is the agent's own choice).
fn offered(suggestions: Option<&Value>) -> Option<Value> {
    (suggestions?.as_array()?.iter())
        .find(|rule| rule["type"] == "addRules" && rule["behavior"] == "allow")
        .cloned()
}

#[cfg(test)]
#[path = "hook_tests.rs"]
mod tests;
