//! Unit tests of the configuration: the example of docs/SESSION.md reads with its defaults,
//! unknown keys are refused, and each rule names what is wrong.

use super::{Command, Config, StoreKind, command_from, is_path, web_address};

const MINIMAL: &str = r#"
issuer = "https://id.localix.ai"
client = "code-web"
origin = "https://code.localix.ai"
path = "/auth"
relay = "https://code.localix.ai/relay"
bind = "0.0.0.0:8081"
metrics_bind = "127.0.0.1:9465"

[store]
kind = "postgres"
max_connections = 10
acquire_timeout = 5
"#;

fn parsed(text: &str) -> Result<Config, &'static str> {
    let config: Config = toml::from_str(text).map_err(|_unread| "unread")?;
    config.check().map(|()| config)
}

#[test]
fn the_contracts_example_reads_with_the_defaults() {
    let config = parsed(MINIMAL).unwrap();
    assert_eq!(config.store.kind, StoreKind::Postgres);
    let t = &config.timing;
    assert_eq!((t.flow, t.idle, t.max), (600, 2_592_000, 7_776_000));
    assert_eq!((t.profile, t.keys_refetch, t.upstream), (86_400, 30, 10));
}

#[test]
fn unknown_keys_are_refused() {
    assert_eq!(
        parsed(&format!("{MINIMAL}\nsecret = \"x\"\n")).err(),
        Some("unread")
    );
    let timing = format!("{MINIMAL}\n[timing]\nflows = 1\n");
    assert_eq!(parsed(&timing).err(), Some("unread"));
    let store = MINIMAL.replace("max_connections", "connections");
    assert_eq!(parsed(&store).err(), Some("unread"));
}

#[test]
fn each_value_is_checked() {
    let bad = [
        (
            "https://code.localix.ai\"\npath",
            "http://code.localix.ai\"\npath",
        ),
        (
            "https://code.localix.ai\"\npath",
            "https://code.localix.ai/x\"\npath",
        ),
        ("\"/auth\"", "\"/auth/\""),
        ("127.0.0.1:9465", "0.0.0.0:9465"),
        ("https://id.localix.ai", "https://id.localix.ai/"),
    ];
    for (from, to) in bad {
        assert!(parsed(&MINIMAL.replace(from, to)).is_err(), "{to}");
    }
    let idle = format!("{MINIMAL}\n[timing]\nidle = 10\nmax = 5\n");
    assert!(parsed(&idle).is_err());
}

#[test]
fn the_local_stand_is_served_over_loopback_http() {
    let stand = MINIMAL
        .replace(
            "https://code.localix.ai\"\npath = \"/auth\"",
            "http://localhost:8787\"\npath = \"/code/auth\"",
        )
        .replace("https://id.localix.ai", "http://localhost:8787/id");
    assert!(parsed(&stand).is_ok());
    assert!(web_address("http://127.0.0.1:8787", false));
    assert!(!web_address("http://localhost:x", false));
    assert!(!web_address("https://a.b?x", true));
    assert!(!is_path("/a//b") && !is_path("/../a") && !is_path("auth"));
}

#[test]
fn ipv6_loopback_addresses_are_parsed_with_or_without_port() {
    assert!(web_address("http://[::1]", false));
    assert!(web_address("http://[::1]:8787", false));
    assert!(web_address("http://[::1]/auth", true));
    assert!(!web_address("http://[::1]:bad", false));
    assert!(!web_address("http://[::1", false));
}

#[test]
fn the_command_is_serve_or_migrate() {
    let args = |a: &[&str]| {
        a.iter()
            .map(|s| (*s).to_owned())
            .collect::<Vec<_>>()
            .into_iter()
    };
    assert_eq!(
        command_from(args(&["migrate"])).ok(),
        Some(Command::Migrate)
    );
    assert!(command_from(args(&["--config", "a.toml"])).is_ok());
    assert!(command_from(args(&[])).is_err());
}
