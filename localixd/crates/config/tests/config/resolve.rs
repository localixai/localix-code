//! Resolving a harness on this machine.

use std::collections::BTreeMap;

use localixd_config::merge::Sourced;
use localixd_config::resolve::{self, HarnessState, Machine, ResolvedHarness, older};
use localixd_contracts::access::PathFlavor;
use localixd_contracts::ext::harnesses::HarnessSource;
use localixd_harness::definition::{HarnessDefinition, Version};
use serde_json::json;

use super::support::def;

/// A machine where `installed` commands are found in `/bin`, each saying its version.
fn machine(installed: &[(&str, &str)], env: &[(&str, &str)]) -> Machine {
    let mut all: BTreeMap<String, String> = [("PATH", "/bin"), ("HOME", "/home/me")]
        .iter()
        .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
        .collect();
    all.extend(env.iter().map(|(k, v)| ((*k).to_owned(), (*v).to_owned())));
    let mut found = BTreeMap::new();
    let mut versions = BTreeMap::new();
    for (command, version) in installed {
        let path = format!("/bin/{command}");
        found.insert((*command).to_owned(), path.clone());
        versions.insert(
            (path, vec!["--version".to_owned()]),
            Version::try_from(*version).unwrap(),
        );
    }
    Machine {
        home: all.get("HOME").cloned(),
        env: all,
        paths: PathFlavor::Posix,
        base: crate::support::BASE,
        found,
        versions,
    }
}

fn claude() -> HarnessDefinition {
    def(json!({
        "id": "claude-code",
        "name": "Claude Code",
        "argv": ["node", "adapter.js"],
        "env": { "ADAPTER_LOG": "1" },
        "passEnv": ["ANTHROPIC_*"],
        "bind": { "CLAUDE_CODE_EXECUTABLE": "claude" },
        "requires": [{ "command": "claude", "versionArgs": ["--version"], "tested": "2.1.330" }],
    }))
}

/// `definition` as the person's own entry, checked against `machine`.
fn resolve_harness(definition: &HarnessDefinition, machine: &Machine) -> ResolvedHarness {
    let sourced = Sourced {
        definition: definition.clone(),
        source: HarnessSource::Config,
        removable: true,
    };
    resolve::resolve_harness(&sourced, machine)
}

fn state(definition: &HarnessDefinition, machine: &Machine) -> serde_json::Value {
    serde_json::to_value(resolve_harness(definition, machine).state).unwrap()
}

fn version(text: &str) -> Version {
    Version::try_from(text).unwrap()
}

#[test]
fn binds_the_installed_command_and_passes_only_the_environment_it_may_see() {
    let env = [
        ("ANTHROPIC_API_KEY", "a"),
        ("OPENAI_API_KEY", "o"),
        ("LC_ALL", "C"),
    ];
    let resolved = resolve_harness(&claude(), &machine(&[("claude", "2.1.330")], &env));
    assert_eq!(resolved.state, HarnessState::Ready);
    let want: BTreeMap<String, String> = [
        ("PATH", "/bin"),
        ("HOME", "/home/me"),
        ("LC_ALL", "C"),
        ("ANTHROPIC_API_KEY", "a"),
        ("ADAPTER_LOG", "1"),
        ("CLAUDE_CODE_EXECUTABLE", "/bin/claude"),
    ]
    .iter()
    .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
    .collect();
    assert_eq!(resolved.env, want);
    assert_eq!(
        serde_json::to_value(&resolved.info).unwrap(),
        json!({ "id": "claude-code", "name": "Claude Code" })
    );
}

#[test]
fn finds_the_folder_its_sessions_are_kept_in_the_variable_it_names_else_its_home() {
    let mut kept = claude();
    kept.sessions_at = Some(
        serde_json::from_value(
            json!({ "env": "CLAUDE_CONFIG_DIR", "home": "~/.claude", "under": "projects" }),
        )
        .unwrap(),
    );
    let found = |env: &[(&str, &str)]| {
        resolve_harness(&kept, &machine(&[("claude", "2.1.330")], env)).sessions_dir
    };
    assert_eq!(found(&[]).as_deref(), Some("/home/me/.claude/projects"));
    assert_eq!(
        found(&[("CLAUDE_CONFIG_DIR", "/work/claude")]).as_deref(),
        Some("/work/claude/projects")
    );
    assert_eq!(
        found(&[("CLAUDE_CONFIG_DIR", "relative")]).as_deref(),
        Some("/home/me/.claude/projects")
    );
    let plain = resolve_harness(&claude(), &machine(&[("claude", "2.1.330")], &[]));
    assert_eq!(plain.sessions_dir, None);
}

#[test]
fn finds_the_folder_its_sessions_are_kept_in_as_windows_writes_it() {
    let found = |sessions_at: serde_json::Value, env: &[(&str, &str)]| {
        let mut kept = claude();
        kept.sessions_at = Some(serde_json::from_value(sessions_at).unwrap());
        let given = Machine {
            home: Some(r"C:\Users\me".to_owned()),
            paths: PathFlavor::Windows,
            ..machine(&[("claude", "2.1.330")], env)
        };
        resolve_harness(&kept, &given).sessions_dir
    };
    let claude = json!({ "env": "CLAUDE_CONFIG_DIR", "home": "~/.claude", "under": "projects" });
    let cases = [
        (None, r"C:\Users\me\.claude\projects"),
        (Some(r"D:\work\claude\"), r"D:\work\claude\projects"),
        (Some("d:/work/claude"), r"D:\work\claude\projects"),
        (Some(r"\\srv\share\claude"), r"\\srv\share\claude\projects"),
        (Some("//srv/share/claude"), r"\\srv\share\claude\projects"),
        // Not absolute here: a drive's current folder, a root of no drive.
        (Some("C:claude"), r"C:\Users\me\.claude\projects"),
        (Some("/work/claude"), r"C:\Users\me\.claude\projects"),
    ];
    for (named, folder) in cases {
        let env: Vec<_> = named
            .map(|named| ("CLAUDE_CONFIG_DIR", named))
            .into_iter()
            .collect();
        assert_eq!(
            found(claude.clone(), &env).as_deref(),
            Some(folder),
            "{named:?}"
        );
    }
    let alone = |home: &str| found(json!({ "home": home }), &[]);
    assert_eq!(alone("~").as_deref(), Some(r"C:\Users\me"));
    assert_eq!(alone(r"~\.x").as_deref(), Some(r"C:\Users\me\.x"));
    assert_eq!(alone(r"C:\agent").as_deref(), Some(r"C:\agent"));
    assert_eq!(alone("agent"), None);
}

#[test]
fn the_home_is_the_one_the_machine_gives_never_a_variable_of_its_environment() {
    let mut kept = claude();
    kept.sessions_at = Some(serde_json::from_value(json!({ "home": "~/.x" })).unwrap());
    let mut given = machine(
        &[("claude", "2.1.330")],
        &[("HOME", "/from/the/environment")],
    );
    given.home = Some("/person".to_owned());
    assert_eq!(
        resolve_harness(&kept, &given).sessions_dir.as_deref(),
        Some("/person/.x")
    );
    given.home = None;
    assert_eq!(
        resolve_harness(&kept, &given).sessions_dir,
        None,
        "no home known: `~` names no folder, and the environment's is not read"
    );
}

#[test]
fn carries_the_modes_under_which_its_agent_acts_without_asking_only_when_named() {
    let mut open = claude();
    open.unguarded_modes = Some(serde_json::from_value(json!(["bypassPermissions"])).unwrap());
    let on = machine(&[("claude", "2.1.330")], &[]);
    let modes = resolve_harness(&open, &on).unguarded_modes.unwrap();
    assert_eq!(
        modes.iter().map(ToString::to_string).collect::<Vec<_>>(),
        ["bypassPermissions"]
    );
    let none = serde_json::to_value(resolve_harness(&claude(), &on)).unwrap();
    assert!(none.get("unguardedModes").is_none());
}

#[test]
fn keeps_a_sign_in_variant_only_where_its_commands_version_meets_its_least() {
    let mut ruled = claude();
    ruled.sign_in = Some(
        serde_json::from_value(json!([{
            "method": "login",
            "flow": "browser",
            "variants": [
                { "flow": "device", "args": ["--device-code"] },
                { "flow": "paste", "args": ["--paste"], "since": "3.0.0" },
            ],
        }]))
        .unwrap(),
    );
    let flows = |version: &str| {
        let on = machine(&[("claude", version)], &[]);
        let resolved = serde_json::to_value(resolve_harness(&ruled, &on)).unwrap();
        let variants = resolved["signIn"][0]["variants"]
            .as_array()
            .unwrap()
            .clone();
        variants
            .iter()
            .map(|variant| variant["flow"].clone())
            .collect::<Vec<_>>()
    };
    assert_eq!(flows("2.1.330"), [json!("device")]);
    assert_eq!(flows("3.0.1"), [json!("device"), json!("paste")]);
    let none = serde_json::to_value(resolve_harness(&claude(), &machine(&[], &[]))).unwrap();
    assert!(none.get("signIn").is_none());
}

#[test]
fn says_a_command_is_missing_or_older_than_the_one_it_was_tested_with() {
    assert_eq!(
        state(&claude(), &machine(&[], &[])),
        json!({ "kind": "missing", "command": "claude" })
    );
    assert_eq!(
        state(&claude(), &machine(&[("claude", "2.1.327")], &[])),
        json!({ "kind": "outdated", "command": "claude", "found": "2.1.327", "tested": "2.1.330" })
    );
    assert_eq!(
        state(&claude(), &machine(&[("claude", "2.2.0")], &[])),
        json!({ "kind": "ready" })
    );
}

#[test]
fn names_the_command_that_decided_the_state_with_the_version_found_and_its_hints() {
    let hinted = def(json!({
        "id": "claude-code",
        "name": "Claude Code",
        "argv": ["node", "adapter.js"],
        "bind": { "CLAUDE_CODE_EXECUTABLE": "claude" },
        "requires": [{ "command": "claude", "tested": "2.1.330", "install": "get claude", "upgrade": "claude update" }],
    }));
    let checked = |machine: &Machine| {
        serde_json::to_value(resolve_harness(&hinted, machine).checked).unwrap()
    };
    let hints = json!({ "command": "claude", "tested": "2.1.330", "install": "get claude", "upgrade": "claude update" });
    assert_eq!(checked(&machine(&[], &[])), hints);
    let mut older_one = hints.clone();
    older_one["found"] = json!("2.1.327");
    assert_eq!(checked(&machine(&[("claude", "2.1.327")], &[])), older_one);
    let mut newer = hints;
    newer["found"] = json!("2.2.0");
    assert_eq!(checked(&machine(&[("claude", "2.2.0")], &[])), newer);
    let mut bare = claude();
    bare.bind = Some(BTreeMap::new());
    bare.requires = Some(Vec::new());
    assert_eq!(resolve_harness(&bare, &machine(&[], &[])).checked, None);
}

#[test]
fn compares_versions_part_by_part() {
    assert!(older(&version("2.1.9"), &version("2.1.10")));
    assert!(!older(&version("0.171.0"), &version("0.171.0")));
    assert!(!older(&version("1.0.0"), &version("0.999.999")));
    assert!(older(
        &version("1.0.99999999999999999999"),
        &version("1.0.100000000000000000000")
    ));
}

/// An adapter that carries its own copy of its agent (`own`, the arguments after its argv that
/// run that copy): with the person's program on PATH it is bound to it as before; without, it
/// is ready and unbound, and its terminal is its own copy; with neither, it is missing.
fn carrying(own: bool) -> HarnessDefinition {
    let mut value = json!({
        "id": "claude-acp",
        "name": "Claude Agent",
        "argv": ["/npm/bin/claude-agent-acp"],
        "terminal": ["claude"],
        "bind": { "CLAUDE_CODE_EXECUTABLE": "claude" },
    });
    if own {
        value["own"] = json!(["--cli"]);
    }
    def(value)
}

#[test]
fn an_adapter_with_its_own_copy_runs_unbound_until_the_persons_program_is_found() {
    let terminal = |resolved: &ResolvedHarness| serde_json::to_value(&resolved.terminal).unwrap();
    let unbound = resolve_harness(&carrying(true), &machine(&[], &[]));
    assert_eq!(unbound.state, HarnessState::Ready);
    assert!(!unbound.env.contains_key("CLAUDE_CODE_EXECUTABLE"));
    assert!(!unbound.set_env.contains_key("CLAUDE_CODE_EXECUTABLE"));
    assert_eq!(
        terminal(&unbound),
        json!(["/npm/bin/claude-agent-acp", "--cli"])
    );
    let bound = resolve_harness(&carrying(true), &machine(&[("claude", "2.1.347")], &[]));
    assert_eq!(bound.state, HarnessState::Ready);
    assert_eq!(
        bound.env.get("CLAUDE_CODE_EXECUTABLE").map(String::as_str),
        Some("/bin/claude")
    );
    assert_eq!(terminal(&bound), json!(["claude"]));
    let neither = resolve_harness(&carrying(false), &machine(&[], &[]));
    assert_eq!(
        serde_json::to_value(&neither.state).unwrap(),
        json!({ "kind": "missing", "command": "claude" })
    );
}
