//! Unit tests of the unified configuration: the minimal file takes the defaults, unknown keys are
//! refused, and each rule names what is wrong (the relay's and the session service's alike).

use super::{Command, Config, StoreKind, command_from, is_path};

const MINIMAL: &str = r#"
issuer = "https://id.localix.ai"
bind = "0.0.0.0:8080"
metrics_bind = "127.0.0.1:9464"

[relay]
url = "https://code.localix.ai/relay"
clients = ["localixd"]
trusted_proxies = ["10.0.0.1"]

[session]
client = "code-web"
origin = "https://code.localix.ai"
path = "/auth"

[store]
kind = "memory"
"#;

fn parsed(text: &str) -> Result<Config, &'static str> {
    let config: Config = toml::from_str(text).map_err(|_unread| "unread")?;
    config.check().map(|()| config)
}

fn with(from: &str, to: &str) -> Result<Config, &'static str> {
    parsed(&MINIMAL.replace(from, to))
}

/// The minimal file with `table` appended (TOML tables after `[store]`).
fn plus(table: &str) -> Result<Config, &'static str> {
    parsed(&format!("{MINIMAL}\n{table}\n"))
}

#[test]
fn a_minimal_file_takes_the_limits_defaults() {
    let config = parsed(MINIMAL).unwrap();
    let l = &config.limits;
    assert_eq!((l.streams_per_device, l.machines_per_account), (32, 16));
    assert_eq!((l.bytes_per_second, l.burst_bytes), (8 << 20, 32 << 20));
    assert_eq!(l.max_frame_bytes, 64 << 10);
    assert_eq!((l.enroll_requests, l.enroll_refusals), (10, 3));
    assert_eq!((l.enroll_requests_per_device, l.computers_held), (5, 8));
    assert_eq!(config.store.kind, StoreKind::Memory);
    assert!(config.relay.pages.is_empty());
}

#[test]
fn a_minimal_file_takes_the_timing_defaults() {
    let config = parsed(MINIMAL).unwrap();
    let r = &config.relay_timing;
    assert_eq!((r.ping, r.silence, r.proof, r.drain), (15, 60, 10, 30));
    assert_eq!(
        (r.enroll_request, r.enroll_window, r.enroll_block),
        (300, 600, 3600)
    );
    assert_eq!(
        (r.enroll_reveal, r.enroll_outcome, r.computers_wait),
        (60, 600, 25)
    );
    let s = &config.session_timing;
    assert_eq!((s.flow, s.idle, s.max), (600, 2_592_000, 7_776_000));
    assert_eq!((s.profile, s.keys_refetch, s.upstream), (86_400, 30, 10));
}

#[test]
fn unknown_keys_are_refused() {
    assert_eq!(plus("secret = \"x\"").err(), Some("unread"));
    assert_eq!(plus("[relay_timing]\npings = 1").err(), Some("unread"));
    assert_eq!(plus("[session_timing]\nflows = 1").err(), Some("unread"));
    assert_eq!(
        with("[store]\nkind", "[store]\nmax = 1\nkind").err(),
        Some("unread")
    );
    assert_eq!(with("path = \"/auth\"\n", "").err(), Some("unread"));
}

#[test]
fn the_store_is_named_and_read_strictly() {
    let postgres = with(
        "kind = \"memory\"",
        "kind = \"postgres\"\nrelay_max_connections = 4\nsession_max_connections = 6\nacquire_timeout = 2",
    )
    .unwrap();
    assert_eq!(postgres.store.kind, StoreKind::Postgres);
    let store = &postgres.store;
    assert_eq!(store.relay_max_connections, Some(4));
    assert_eq!(
        (store.session_max_connections, store.acquire_timeout),
        (Some(6), Some(2))
    );
    assert_eq!(with("\"memory\"", "\"disk\"").err(), Some("unread"));
    assert_eq!(
        with("[store]\nkind = \"memory\"\n", "").err(),
        Some("unread")
    );
}

#[test]
fn each_wrong_value_is_named() {
    let named = |from: &str, to: &str, name: &str| {
        let why = with(from, to).err().unwrap_or_default();
        assert!(why.starts_with(name), "{to}: {why}");
    };
    named("https://id.localix.ai", "https://id.localix.ai/", "issuer");
    named(
        "https://code.localix.ai/relay",
        "ftp://code.localix.ai",
        "relay.url",
    );
    named("[\"localixd\"]", "[]", "relay.clients");
    named(
        "https://code.localix.ai\"\npath",
        "http://code.localix.ai\"\npath",
        "session.origin",
    );
    named(
        "https://code.localix.ai\"\npath",
        "https://code.localix.ai/x\"\npath",
        "session.origin",
    );
    named("\"/auth\"", "\"/auth/\"", "session.path");
    named("\"/auth\"", "\"/relay\"", "session.path");
    named("client = \"code-web\"", "client = \"\"", "session.client");
    named("127.0.0.1:9464", "0.0.0.0:9464", "metrics_bind");
}

#[test]
fn limits_and_timings_are_positive_and_ordered() {
    for bad in [
        "[limits]\ncomputers_held = 0",
        "[limits]\nconnections = 0",
        "[relay_timing]\nping = 60\nsilence = 60",
        "[relay_timing]\ncomputers_wait = 0",
        "[session_timing]\nidle = 10\nmax = 5",
        "[session_timing]\nupstream = 0",
    ] {
        assert!(plus(bad).unwrap_err().starts_with("limits"), "{bad}");
    }
}

#[test]
fn the_local_stand_is_served_over_loopback_http() {
    let stand = MINIMAL
        .replace(
            "https://code.localix.ai/relay",
            "http://localhost:8787/code/relay",
        )
        .replace(
            "https://code.localix.ai\"\npath = \"/auth\"",
            "http://localhost:8787\"\npath = \"/code/auth\"",
        )
        .replace("https://id.localix.ai", "http://localhost:8787/id");
    assert!(parsed(&stand).is_ok());
    for good in [
        "http://[::1]",
        "http://[::1]:8080",
        "https://id.localix.ai/realms/Code",
    ] {
        assert!(with("https://id.localix.ai", good).is_ok(), "{good}");
    }
    for bad in [
        "https://",
        "https://id.localix.ai?x=1",
        "https://user@id.localix.ai",
        "http://id.localix.ai",
    ] {
        assert!(
            with("https://id.localix.ai", bad)
                .unwrap_err()
                .starts_with("issuer"),
            "{bad}"
        );
    }
    assert!(!is_path("/a//b") && !is_path("/../a") && !is_path("auth") && is_path("/code/auth"));
}

#[test]
fn pages_name_their_own_client_and_the_origins_served() {
    let page = |body: &str| plus(&format!("[[relay.pages]]\n{body}"));
    let good = page(
        "client = \"localix-web\"\norigins = [\"https://tauri.localhost\", \"tauri://localhost\"]",
    )
    .unwrap();
    assert_eq!(good.relay.pages[0].origins.len(), 2);
    for bad in [
        "client = \"localixd\"\norigins = [\"https://code.localix.ai\"]",
        "client = \"localix-web\"\norigins = []",
        "client = \"localix-web\"\norigins = [\"https://code.localix.ai/\"]",
        "client = \"localix-web\"\norigins = [\"https://code.localix.ai/relay\"]",
        "client = \"localix-web\"\norigins = [\"http://example.com\"]",
        "client = \"localix-web\"\norigins = [\"tauri://example.com\"]",
        "client = \"\"\norigins = [\"https://code.localix.ai\"]",
    ] {
        assert!(page(bad).unwrap_err().starts_with("relay.pages"), "{bad}");
    }
    assert_eq!(page("client = \"localix-web\"").err(), Some("unread"));
    let two = |second: &str| {
        let first =
            "[[relay.pages]]\nclient = \"code-web\"\norigins = [\"https://code.localix.ai\"]";
        plus(&format!("{first}\n[[relay.pages]]\n{second}"))
    };
    assert!(two("client = \"localix-web\"\norigins = [\"https://tauri.localhost\"]").is_ok());
    let twice = two("client = \"code-web\"\norigins = [\"https://tauri.localhost\"]");
    assert!(twice.unwrap_err().starts_with("relay.pages"));
    let shared = two("client = \"localix-web\"\norigins = [\"https://code.localix.ai\"]");
    assert!(shared.unwrap_err().starts_with("relay.pages"));
}

#[test]
fn the_proxies_in_front_are_named_and_read_strictly() {
    let relay = |extra: &str| with("trusted_proxies = [\"10.0.0.1\"]", extra);
    let proxies = relay("trusted_proxies = [\"127.0.0.1\", \"10.0.0.0/8\"]").unwrap();
    assert_eq!(proxies.relay.trusted_proxies.len(), 2);
    let bad = relay("trusted_proxies = [\"not-a-cidr\"]");
    assert!(bad.unwrap_err().starts_with("relay.trusted_proxies"));
    // An https relay is behind a proxy, whose address would stand for every guest's.
    for unnamed in ["", "trusted_proxies = []"] {
        let why = relay(unnamed).unwrap_err();
        assert!(why.starts_with("relay.trusted_proxies: required"), "{why}");
    }
    let named = |header: &str| {
        relay(&format!(
            "trusted_proxies = [\"10.0.0.1\"]\nclient_ip_header = \"{header}\""
        ))
    };
    assert!(named("CF-Connecting-IP").is_ok());
    let why = named("not a header").unwrap_err();
    assert!(why.starts_with("relay.client_ip_header"), "{why}");
}

#[test]
fn mcp_resources_are_validated_strictly() {
    let device = "34750f98bd59fcfc946da45aaabe933b";
    let table = |list: &str, devices: &str| {
        plus(&format!(
            "[relay.mcp]\nresources = [{list}]\ndevices = [{devices}]"
        ))
    };
    let one = "\"https://mcp.localix.ai/computer\"";
    // Without its servers' devices named, any key would open a stream with a resource's token.
    let short = "\"34750f98\"";
    let twice = format!("\"{device}\", \"{device}\"");
    for bad in ["", short, twice.as_str()] {
        let why = table(one, bad).unwrap_err();
        assert!(why.starts_with("relay.mcp.devices"), "{bad}: {why}");
    }
    assert!(
        plus("[relay.mcp]").is_ok(),
        "no resource, no server to name"
    );
    let mcp = |list: &str| table(list, &format!("\"{device}\""));
    let ok = mcp(one).unwrap();
    assert_eq!(ok.relay.mcp.devices, [device]);
    assert_eq!(
        ok.relay.mcp.resources,
        vec!["https://mcp.localix.ai/computer"]
    );
    for bad in [
        "\"https://mcp.localix.ai/computer\", \"https://mcp.localix.ai/computer\"",
        "\"https://code.localix.ai/relay\"",
        "\"http://mcp.localix.ai/computer\"",
    ] {
        assert!(
            mcp(bad).unwrap_err().starts_with("relay.mcp.resources"),
            "{bad}"
        );
    }
}

#[test]
fn the_command_is_serve_or_migrate() {
    let args = |a: &[&str]| command_from(a.iter().map(|s| (*s).to_owned()));
    assert_eq!(args(&["migrate"]).ok(), Some(Command::Migrate));
    assert_eq!(
        args(&["--config", "a.toml"]).ok(),
        Some(Command::Serve("a.toml".into()))
    );
    assert!(args(&[]).is_err());
    assert!(args(&["migrate", "--config", "a.toml"]).is_err());
}

#[test]
fn a_cluster_table_is_refused_since_one_process_serves_a_database() {
    let table = "[cluster]\npeer_bind = \"0.0.0.0:8081\"\npeers = [\"a:8081\", \"b:8081\"]";
    assert!(parsed(&format!("{MINIMAL}\n{table}\n")).is_err());
}
