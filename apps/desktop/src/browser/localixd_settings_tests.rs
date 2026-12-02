//! Settings says of each agent localixd lists whether it runs here, and what it needs if not.

use serde_json::json;

use super::agents_of;

#[test]
fn each_agent_is_said_with_whether_it_runs_and_what_it_needs() {
    let listed = json!([
        { "id": "claude-acp", "name": "Claude Code", "state": { "kind": "ready" }, "source": "detected" },
        { "id": "codex-acp", "name": "Codex", "state": { "kind": "missing", "command": "codex-acp" } },
        { "id": "old", "state": { "kind": "outdated", "command": "old", "found": "1.0.0", "tested": "1.2.0" } },
    ]);
    let agents = agents_of(listed.to_string().as_bytes()).unwrap();
    assert_eq!(
        agents,
        vec![
            json!({ "id": "claude-acp", "name": "Claude Code", "says": "Ready", "ok": true }),
            json!({ "id": "codex-acp", "name": "Codex", "says": "Needs codex-acp, which is not installed", "ok": false }),
            json!({ "id": "old", "name": "old", "says": "Version 1.0.0, older than 1.2.0", "ok": true }),
        ]
    );
    assert!(agents_of(b"not json").is_err());
}
