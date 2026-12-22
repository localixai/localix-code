//! The adapters' list: whole as built in, each adapter's rules given to its definition where it
//! has none, the copy it carries where the system has builds of it, and a damaged list refused.

use super::{BUILT_IN, built_in, parse};

#[test]
fn the_built_in_list_reads_whole() {
    let list = built_in();
    assert_ne!(list.len(), 0);
    assert_eq!(parse(BUILT_IN).map(|list| list.len()), Some(list.len()));
    // Every entry with rules in the text kept them: a rule that did not read would be no list.
    let ruled = BUILT_IN.matches("\"limits\"").count();
    assert_eq!(list.iter().filter(|a| a.limits.is_some()).count(), ruled);
    let marked = BUILT_IN.matches("\"subagents\"").count();
    assert_eq!(
        list.iter().filter(|a| a.subagents.is_some()).count(),
        marked
    );
    let bound = BUILT_IN.matches("\"bind\"").count();
    assert_ne!(bound, 0);
    assert_eq!(list.iter().filter(|a| a.bind.is_some()).count(), bound);
    let sessions = BUILT_IN.matches("\"sessionsAt\"").count();
    assert_ne!(sessions, 0);
    assert_eq!(
        list.iter().filter(|a| a.sessions_at.is_some()).count(),
        sessions
    );
}

#[test]
fn a_definition_of_an_adapters_id_takes_its_rules_where_it_has_none() {
    let definition = |id: &str, own: bool| {
        let mut value = serde_json::json!({ "id": id, "name": id, "argv": [id] });
        if own {
            value["limits"] = serde_json::json!({
                "at": ["_meta", "own"], "window": ["w"], "used": ["u"], "usedOf": 100,
                "windows": {},
            });
        }
        serde_json::from_value::<super::HarnessDefinition>(value).unwrap()
    };
    let list = built_in();
    let given = [
        definition("claude-acp", false),
        definition("claude-acp", true),
        definition("someone-else", false),
    ];
    let ruled = super::ruled(&list, given.to_vec(), true);
    assert!(
        ruled[0].limits.is_some() && ruled[0].subagents.is_some() && ruled[0].sessions_at.is_some()
    );
    assert_eq!(ruled[1].limits, given[1].limits, "its own are kept");
    assert!(
        ruled[1].subagents.is_some(),
        "what it does not say is given"
    );
    assert_eq!(ruled[2], given[2]);
}

#[test]
fn an_adapter_is_bound_to_the_persons_agent_unless_its_definition_binds() {
    let definition = |id: &str, bind: Option<serde_json::Value>| {
        let mut value = serde_json::json!({ "id": id, "name": id, "argv": [id] });
        if let Some(bind) = bind {
            value["bind"] = bind;
        }
        serde_json::from_value::<super::HarnessDefinition>(value).unwrap()
    };
    let given = [
        definition("claude-acp", None),
        definition("claude-acp", Some(serde_json::json!({ "OWN": "own" }))),
        definition("someone-else", None),
    ];
    let ruled = super::ruled(&built_in(), given.to_vec(), true);
    let bound = serde_json::to_value(&ruled[0].bind).unwrap();
    assert_eq!(
        bound,
        serde_json::json!({ "CLAUDE_CODE_EXECUTABLE": "claude" })
    );
    assert_eq!(ruled[1].bind, given[1].bind, "its own are kept");
    assert_eq!(ruled[2], given[2]);
}

#[test]
fn an_adapters_agent_command_is_its_terminal_unless_its_definition_names_one() {
    let definition = |id: &str, terminal: Option<&str>| {
        let mut value = serde_json::json!({ "id": id, "name": id, "argv": [id] });
        if let Some(terminal) = terminal {
            value["terminal"] = serde_json::json!([terminal]);
        }
        serde_json::from_value::<super::HarnessDefinition>(value).unwrap()
    };
    let given = [
        definition("claude-acp", None),
        definition("claude-acp", Some("own")),
        definition("someone-else", None),
    ];
    let ruled = super::ruled(&built_in(), given.to_vec(), true);
    let terminal = serde_json::to_value(&ruled[0].terminal).unwrap();
    assert_eq!(terminal, serde_json::json!(["claude"]));
    assert_eq!(ruled[1].terminal, given[1].terminal, "its own is kept");
    assert_eq!(ruled[2], given[2]);
}

#[test]
fn an_adapter_that_carries_its_agent_runs_its_own_copy_where_the_system_has_one() {
    let definition = |id: &str| {
        let value = serde_json::json!({ "id": id, "name": id, "argv": [id] });
        serde_json::from_value::<super::HarnessDefinition>(value).unwrap()
    };
    let given = [definition("claude-acp"), definition("codex-acp")];
    let here = super::ruled(&built_in(), given.to_vec(), true);
    assert_eq!(json(&here[0].own), serde_json::json!(["--cli"]));
    assert_eq!(json(&here[1].own), serde_json::json!(["cli"]));
    assert_eq!(
        here[0].requires, None,
        "it needs nothing: it runs its own copy"
    );
    // A system with no build of the adapter's own (Android): the person's program is needed,
    // and the agent's own install page says where to get it.
    let bare = super::ruled(&built_in(), given.to_vec(), false);
    assert_eq!(bare[0].own, None);
    assert_eq!(
        json(&bare[0].requires),
        serde_json::json!([{ "command": "claude", "url": "https://code.claude.com/docs/en/setup" }])
    );
    assert_eq!(
        json(&bare[1].requires),
        serde_json::json!([{ "command": "codex", "url": "https://learn.chatgpt.com/docs/codex/cli" }])
    );
    // A definition's own say is kept.
    let mut own = definition("claude-acp");
    own.own = Some(serde_json::from_value(serde_json::json!(["own"])).unwrap());
    own.requires =
        Some(serde_json::from_value(serde_json::json!([{ "command": "claude" }])).unwrap());
    let kept = super::ruled(&built_in(), vec![own.clone()], false);
    assert_eq!((&kept[0].own, &kept[0].requires), (&own.own, &own.requires));
}

/// A value as JSON, for comparing what serializes.
fn json<T: serde::Serialize>(value: &T) -> serde_json::Value {
    serde_json::to_value(value).unwrap()
}

/// Codex as the daemon installs it: an npm build run with node, so its definition requires
/// `node` already (or the path it was found at). It is given its own copy all the same, and where
/// the system has none, the agent's command is required beside node, with its install page.
#[test]
fn an_adapter_that_already_requires_a_command_is_given_its_copy_too() {
    let value = serde_json::json!({
        "id": "codex-acp", "name": "Codex", "argv": ["node", "/agents/codex-acp/index.js"],
        "requires": [{ "command": "node", "url": "https://nodejs.org" }],
    });
    let given = [serde_json::from_value::<super::HarnessDefinition>(value).unwrap()];
    let here = super::ruled(&built_in(), given.to_vec(), true);
    assert_eq!(json(&here[0].own), serde_json::json!(["cli"]));
    assert_eq!(here[0].requires, given[0].requires, "nothing more required");
    let bare = super::ruled(&built_in(), given.to_vec(), false);
    assert_eq!(
        json(&bare[0].requires),
        serde_json::json!([
            { "command": "node", "url": "https://nodejs.org" },
            { "command": "codex", "url": "https://learn.chatgpt.com/docs/codex/cli" },
        ])
    );
}

#[test]
fn every_adapter_names_its_agents_install_page() {
    for adapter in built_in() {
        let url = adapter.url.as_ref().map(|url| url.as_str().to_owned());
        assert!(
            url.is_some_and(|url| url.starts_with("https://")),
            "{}",
            adapter.harness
        );
    }
}

#[test]
fn a_command_with_a_path_or_an_empty_id_is_no_list() {
    let one = |harness: &str, command: &str, package: &str| {
        format!(r#"[{{"harness":"{harness}","command":"{command}","package":"{package}"}}]"#)
    };
    assert!(parse(&one("a-acp", "a", "a-acp")).is_some());
    assert!(parse(&one("a-acp", "a", "@s/a-acp")).is_some());
    assert_eq!(parse(&one("a-acp", "/bin/a", "a-acp")), None);
    assert_eq!(parse(&one("", "a", "a-acp")), None);
    assert_eq!(parse(&one("a-acp", "a", "a-acp@1.0.0")), None);
    assert_eq!(parse(&one("a-acp", "a", "@s/a-acp@1.0.0")), None);
    assert_eq!(parse(&one("a-acp", "a", "@s")), None);
    assert_eq!(
        parse(r#"[{"harness":"a","command":"a","package":"a","x":1}]"#),
        None
    );
    assert_eq!(parse("{}"), None);
}
