//! Tests of `hook`: what Claude Code's `PermissionRequest` hook prints for each answer, and that
//! whatever it does not know is `{}`, never a no.

use std::sync::Mutex;

use serde_json::{Value, json};

use super::decided;

const RULE: &str = r#"{"type":"addRules","rules":[{"toolName":"Bash","ruleContent":"npm test:*"}],"behavior":"allow","destination":"localSettings"}"#;

fn request(tool: &str) -> String {
    json!({
        "session_id": "s1",
        "hook_event_name": "PermissionRequest",
        "permission_mode": "default",
        "tool_name": tool,
        "tool_input": {"command": "npm test", "description": "Run the tests"},
        "permission_suggestions": [
            {"type": "setMode", "mode": "acceptEdits", "destination": "session"},
            serde_json::from_str::<Value>(RULE).unwrap(),
        ],
    })
    .to_string()
}

/// The decision printed when the app answers `choice`, and what it was asked.
fn answered(choice: &str) -> (Value, Value) {
    let asked = Mutex::new(Value::Null);
    let printed = decided(&request("Bash"), Some("t3"), &|params| {
        *asked.lock().unwrap() = params.clone();
        Some(json!({"choice": choice}))
    });
    (
        serde_json::from_str(&printed).unwrap(),
        asked.into_inner().unwrap(),
    )
}

fn decision(printed: &Value) -> &Value {
    assert_eq!(
        printed["hookSpecificOutput"]["hookEventName"],
        "PermissionRequest"
    );
    &printed["hookSpecificOutput"]["decision"]
}

#[test]
fn the_app_is_asked_for_the_terminal_with_the_tool_and_whether_a_rule_is_offered() {
    let (_, asked) = answered("allow");
    assert_eq!(
        asked,
        json!({
            "pane": "t3",
            "tool": "Bash",
            "input": {"command": "npm test", "description": "Run the tests"},
            "always": true,
        })
    );
}

#[test]
fn allow_always_and_deny_are_the_hooks_decisions() {
    assert_eq!(
        *decision(&answered("allow").0),
        json!({"behavior": "allow"})
    );
    let rule: Value = serde_json::from_str(RULE).unwrap();
    assert_eq!(
        *decision(&answered("always").0),
        json!({"behavior": "allow", "updatedPermissions": [rule]}),
        "the rule the agent offered, echoed as it came"
    );
    assert_eq!(
        *decision(&answered("deny").0),
        json!({"behavior": "deny", "message": "The person denied this in Localix Terminal's Event Center."})
    );
}

#[test]
fn what_is_not_known_is_nothing_said_and_never_a_no() {
    let never = |_: &Value| -> Option<Value> { panic!("the app is not asked") };
    assert_eq!(decided(&request("Bash"), None, &never), "{}");
    assert_eq!(decided(&request("Bash"), Some(""), &never), "{}");
    assert_eq!(decided("not json", Some("t3"), &never), "{}");
    assert_eq!(decided("{}", Some("t3"), &never), "{}");
    // A question's choices and a plan's approval are answers of their own: the terminal's.
    assert_eq!(
        decided(&request("AskUserQuestion"), Some("t3"), &never),
        "{}"
    );
    assert_eq!(decided(&request("ExitPlanMode"), Some("t3"), &never), "{}");
    let gone = |_: &Value| None;
    assert_eq!(decided(&request("Bash"), Some("t3"), &gone), "{}");
    let undecided = |_: &Value| Some(json!({"choice": "undecided"}));
    assert_eq!(decided(&request("Bash"), Some("t3"), &undecided), "{}");
}

#[test]
fn with_no_rule_offered_always_is_not_offered() {
    let plain = json!({"tool_name": "Bash", "tool_input": {"command": "ls"}}).to_string();
    let asked = Mutex::new(Value::Null);
    decided(&plain, Some("t3"), &|params| {
        *asked.lock().unwrap() = params.clone();
        Some(json!({"choice": "always"}))
    });
    assert_eq!(asked.into_inner().unwrap()["always"], false);
}
