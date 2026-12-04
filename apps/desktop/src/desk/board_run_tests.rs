//! Tests of `board_run`.

use serde_json::json;

use super::*;

fn started(agent: &str, prompt: &str) -> Result<String, String> {
    match agent {
        "codex" => Ok(format!("codex '{prompt}'")),
        other => Err(format!("{other} is not installed")),
    }
}

#[test]
fn a_run_names_the_agents_worker_and_starts_it_on_its_card() {
    let (action, run) = prepared(
        json!({"op": "run", "card": "C3", "agent": "codex"}),
        started,
    )
    .unwrap();
    assert_eq!(action["who"], "codex-c3");
    let Some(Started::Terminal {
        command,
        title,
        who,
    }) = run
    else {
        panic!("not a terminal: {run:?}");
    };
    assert_eq!((title.as_str(), who.as_str()), ("c3 · codex", "codex-c3"));
    assert!(command.starts_with("codex '"), "{command}");
    for told in ["card c3", "worker codex-c3", "`.localix/board.json`"] {
        assert!(command.contains(told), "{told}: {command}");
    }
}

#[test]
fn another_action_is_the_boards_and_a_run_without_its_agent_is_refused() {
    let accept = json!({"op": "accept", "card": "c1"});
    assert_eq!(prepared(accept.clone(), started).unwrap(), (accept, None));
    let missing = prepared(
        json!({"op": "run", "card": "c1", "agent": "gemini"}),
        started,
    );
    assert_eq!(missing.unwrap_err(), "gemini is not installed");
    assert!(prepared(json!({"op": "run", "card": "c1"}), started).is_err());
}

#[test]
fn a_run_in_a_chat_names_its_worker_and_carries_the_first_message_alone() {
    let (action, run) = prepared(
        json!({"op": "run", "card": "C3", "agent": "chat"}),
        |_, _| Err("no program is started for a chat".into()),
    )
    .unwrap();
    assert_eq!(action["who"], "chat-c3");
    let Some(Started::Chat { prompt, who }) = run else {
        panic!("not a chat: {run:?}");
    };
    assert_eq!(who, "chat-c3");
    for told in ["card c3", "worker chat-c3", "`.localix/board.json`"] {
        assert!(prompt.contains(told), "{told}: {prompt}");
    }
}
