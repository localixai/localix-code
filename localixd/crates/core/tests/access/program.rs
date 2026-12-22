//! A program a call names to run on this machine: what adding an agent by its command needs (S1).

use localixd_contracts::access::{Capability, Decision};
use serde_json::json;

use crate::fixture::Daemon;
use crate::grants::{device, owner};
use crate::refused;

/// "adding an agent by its command names a program to run here: it needs `mcp.local` beside
/// `daemon.update`, asked of the owner where the grant asks; one of the registry's does not"
#[test]
fn an_agent_added_by_its_command_needs_a_local_program_too() {
    let add = "_ai.localix/harnesses/add";
    let command = json!({ "name": "Mine", "argv": ["my-agent", "--acp"] });
    let by_command = json!({ "id": "mine", "command": command });
    let updates = |local| {
        let allowed = (Capability::DaemonUpdate, Decision::Allow);
        device(&[allowed, (Capability::McpLocal, local)], None, None)
    };
    let mut daemon = Daemon::new();
    let laptop = daemon.client(owner());
    let phone = daemon.client(updates(Decision::Deny));
    let req = daemon.send(phone, add, by_command.clone());
    let error = daemon.outcome(phone, req).unwrap_err();
    assert_eq!(refused(&error), ("not-granted", "mcp.local"));
    let req = daemon.send(phone, add, json!({ "id": "mine" }));
    assert!(daemon.outcome(phone, req).is_ok(), "the registry's");
    let req = daemon.send(laptop, add, by_command.clone());
    assert!(daemon.outcome(laptop, req).is_ok(), "the owner's");
    // Allowed the program alone, it may not change the agents.
    let program = (Capability::McpLocal, Decision::Allow);
    let tablet = daemon.client(device(&[program], None, None));
    let req = daemon.send(tablet, add, by_command.clone());
    let error = daemon.outcome(tablet, req).unwrap_err();
    assert_eq!(refused(&error), ("not-granted", "daemon.update"));
    let asks = daemon.client(updates(Decision::Ask));
    let req = daemon.send(asks, add, by_command);
    let asked = daemon.asks_to(laptop);
    assert_eq!(asked.len(), 1);
    assert_eq!(asked[0].1["capability"], "mcp.local");
    daemon.answer_ask(laptop, asked[0].0, "once");
    assert!(daemon.outcome(asks, req).is_ok());
}

/// "a manager's yes lets a call on only while the device's grant denies nothing the call needs":
/// what was asked, or what was passed before it, taken away while the ask was on the screen, the
/// call is refused, and an "always" gives nothing back.
#[test]
fn a_yes_after_the_grant_denies_the_call_lets_nothing_through() {
    let add = "_ai.localix/harnesses/add";
    let command = json!({ "name": "Mine", "argv": ["my-agent", "--acp"] });
    let grant = |update, local| {
        let decided = [
            (Capability::DaemonUpdate, update),
            (Capability::McpLocal, local),
        ];
        device(&decided, None, None)
    };
    for (now, denied) in [
        (grant(Decision::Deny, Decision::Ask), "daemon.update"),
        (grant(Decision::Allow, Decision::Deny), "mcp.local"),
    ] {
        for answer in ["once", "session", "always"] {
            let mut daemon = Daemon::new();
            let laptop = daemon.client(owner());
            let phone = daemon.client(grant(Decision::Allow, Decision::Ask));
            let params = json!({ "id": "mine", "command": command });
            let held = daemon.send(phone, add, params);
            let ask = daemon.asks_to(laptop)[0].0;
            daemon.regrant(vec![owner(), now.clone()]);
            daemon.answer_ask(laptop, ask, answer);
            let answers = daemon.answers(phone, held);
            assert_eq!(answers.len(), 1, "{denied}, {answer}: answered at once");
            let error = serde_json::to_value(answers[0].as_ref().unwrap_err()).unwrap();
            assert_eq!(refused(&error), ("not-granted", denied), "{answer}");
            assert!(daemon.kept().is_empty(), "{denied}, {answer}");
        }
    }
}
