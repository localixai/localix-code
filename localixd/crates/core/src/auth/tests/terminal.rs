//! A terminal sign-in: the daemon says at a harness's `initialize` that it runs one, and a
//! terminal method the harness lists is kept with what the daemon runs for it, which no client
//! is told (a client opens a terminal of the `signIn` source).

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ext::sign_in::AuthMethodKind;
use localixd_contracts::frame::ToHarness;

use super::*;
use crate::effect::Effect;
use crate::harnesses::SignInRun;

/// `entry` with an argv of two words and a variable its definition sets.
fn entry_set(name: &str) -> HarnessEntry {
    let mut entry = entry(name);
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
