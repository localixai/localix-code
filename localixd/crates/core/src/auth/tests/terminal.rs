//! A terminal sign-in: the daemon says at a harness's `initialize` that it runs one, and a
//! terminal method the harness lists is kept with what the daemon runs for it, which no client
//! is told (a client opens a terminal of the `signIn` source).

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ext::sign_in::{AuthFlow, AuthMethodKind};
use localixd_contracts::frame::ToHarness;

use super::*;
use crate::effect::Effect;
use crate::harnesses::{Declared, FlowChange, Launch, SignInRule, SignInRun};

/// A ready harness with an argv of two words and a variable its definition sets.
fn entry_set(name: &str) -> HarnessEntry {
    let mut entry = HarnessEntry::ready(name);
    entry.launch = Some(Launch {
        argv: vec![format!("/opt/{name}"), "--acp".to_owned()],
        env: BTreeMap::from([("PATH".to_owned(), "/bin".to_owned())]),
    });
    entry.checked.set_env = BTreeMap::from([
        ("AGENT_HOME".to_owned(), "/home/agent".to_owned()),
        ("LOGIN_MODE".to_owned(), "plain".to_owned()),
    ]);
    entry
}

fn world_set() -> World {
    let pool = Pool::new(vec![entry_set("a")], Some(id("a")));
    let mut world = World::new("0".to_owned(), pool, 1, 0);
    world.peers.open(ConnId::new(1), DeviceGrant::owner());
    world
        .peers
        .initialized(ConnId::new(1), crate::Speaks::Extension);
    world
}

#[test]
fn the_daemon_says_it_runs_terminal_sign_ins() {
    let mut world = world_set();
    call(&mut Auth, &mut world, 1, "auth/status", json!({}));
    let request = world.out.iter().find_map(|effect| {
        let Effect::Harness(_, ToHarness::Initialize { request, .. }) = effect else {
            return None;
        };
        Some(request.clone())
    });
    let request = serde_json::to_value(request.unwrap()).unwrap();
    assert_eq!(request["capabilities"]["auth"], json!({ "terminal": {} }));
    assert_eq!(
        request["capabilities"]["elicitation"],
        json!({ "form": {}, "url": {} })
    );
}

#[test]
fn a_terminal_method_is_kept_with_its_command() {
    let mut world = world_set();
    call(&mut Auth, &mut world, 1, "auth/status", json!({}));
    let methods = json!([
        { "type": "agent", "methodId": "browser", "name": "Browser" },
        {
            "type": "terminal",
            "methodId": "cli",
            "name": "In a terminal",
            "args": ["auth", "login"],
            "env": [{ "name": "LOGIN_MODE", "value": "device" }, { "name": "EXTRA", "value": "1" }],
        },
    ]);
    started(&mut world, json!({ "authMethods": methods }));
    let methods = world.pool().sign_in_methods(&id("a")).unwrap();
    assert_eq!(methods[0].run, None);
    assert_eq!(methods[1].told.kind, AuthMethodKind::Terminal);
    let variable = |name: &str, value: &str| (name.to_owned(), value.to_owned());
    assert_eq!(
        methods[1].run,
        Some(SignInRun {
            argv: vec![
                "/opt/a".into(),
                "--acp".into(),
                "auth".into(),
                "login".into()
            ],
            // The method's own value wins; the daemon's base environment is not repeated (S3).
            env: BTreeMap::from([
                variable("AGENT_HOME", "/home/agent"),
                variable("EXTRA", "1"),
                variable("LOGIN_MODE", "device"),
            ]),
        })
    );
}

#[test]
fn no_client_is_told_what_a_terminal_method_runs() {
    let mut world = world_set();
    call(&mut Auth, &mut world, 1, "auth/status", json!({}));
    let terminal = json!([{ "type": "terminal", "methodId": "cli", "name": "CLI", "args": ["x"] }]);
    started(&mut world, json!({ "authMethods": terminal }));
    let told = world.pool().auth_methods(&id("a")).unwrap();
    assert_eq!(
        serde_json::to_value(&told).unwrap(),
        json!([{ "id": "cli", "name": "CLI", "kind": "terminal" }])
    );
}

#[test]
fn a_terminal_method_tells_the_flows_its_definition_declares() {
    let mut entry = entry_set("a");
    entry.checked.terminal = Some(vec!["/opt/a-cli".to_owned()]);
    entry.checked.sign_in = vec![
        SignInRule {
            method: "cli".to_owned(),
            declared: None,
            flow: Some(AuthFlow::Browser),
            variants: vec![FlowChange {
                flow: AuthFlow::Device,
                args: vec!["--device-code".to_owned()],
                env: BTreeMap::from([("NO_OPEN".to_owned(), "1".to_owned())]),
            }],
        },
        // A method the harness does not list: its interactive command signs it in.
        SignInRule {
            method: "cli-login".to_owned(),
            declared: Some(Declared {
                name: "Log in with the CLI".to_owned(),
                args: vec!["login".to_owned()],
            }),
            flow: Some(AuthFlow::Browser),
            variants: vec![FlowChange {
                flow: AuthFlow::Device,
                args: vec!["--device-auth".to_owned()],
                env: BTreeMap::new(),
            }],
        },
    ];
    let pool = Pool::new(vec![entry], Some(id("a")));
    let mut world = World::new("0".to_owned(), pool, 1, 0);
    world.peers.open(ConnId::new(1), DeviceGrant::owner());
    call(&mut Auth, &mut world, 1, "auth/status", json!({}));
    let terminal = json!([
        { "type": "agent", "methodId": "browser", "name": "Browser" },
        { "type": "terminal", "methodId": "cli", "name": "CLI", "args": ["login"] },
    ]);
    started(&mut world, json!({ "authMethods": terminal }));
    let told = world.pool().auth_methods(&id("a")).unwrap();
    assert_eq!(
        serde_json::to_value(&told).unwrap(),
        json!([
            { "id": "browser", "name": "Browser", "kind": "agent" },
            { "id": "cli", "name": "CLI", "kind": "terminal", "flow": "browser", "flows": ["browser", "device"] },
            { "id": "cli-login", "name": "Log in with the CLI", "kind": "terminal", "flow": "browser", "flows": ["browser", "device"] },
        ])
    );
    let methods = world.pool().sign_in_methods(&id("a")).unwrap();
    let device = &methods[1].variants[0].run;
    assert_eq!(device.argv.join(" "), "/opt/a --acp login --device-code");
    assert_eq!(device.env.get("NO_OPEN").map(String::as_str), Some("1"));
    assert_eq!(
        device.env.get("AGENT_HOME").map(String::as_str),
        Some("/home/agent")
    );
    let declared = methods[2].run.as_ref().unwrap();
    assert_eq!(declared.argv.join(" "), "/opt/a-cli login");
    assert_eq!(
        declared.env.get("AGENT_HOME").map(String::as_str),
        Some("/home/agent")
    );
    assert_eq!(
        methods[2].variants[0].run.argv.join(" "),
        "/opt/a-cli login --device-auth"
    );
}
