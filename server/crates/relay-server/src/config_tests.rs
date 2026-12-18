//! Unit tests of the configuration: the minimal file takes the defaults, and each rule names
//! what is wrong.

use super::{Command, Config, StoreKind, command_from};

const MINIMAL: &str = r#"
issuer = "https://id.localix.ai"
url = "https://code.localix.ai/relay"
bind = "0.0.0.0:8080"
metrics_bind = "127.0.0.1:9464"
clients = ["localixd"]
store = { kind = "memory" }
"#;

fn parsed(text: &str) -> Result<Config, &'static str> {
    let config: Config = toml::from_str(text).map_err(|_unread| "unread")?;
    config.check().map(|()| config)
}

#[test]
fn a_minimal_file_takes_the_defaults() {
    let config = parsed(MINIMAL).unwrap();
    assert_eq!(config.limits.streams_per_device, 32);
    assert_eq!(config.limits.machines_per_account, 16);
    assert_eq!(
        (config.limits.bytes_per_second, config.limits.burst_bytes),
        (8 << 20, 32 << 20)
    );
    assert_eq!(config.limits.max_frame_bytes, 32 << 20);
    assert_eq!(
        (
            config.timing.ping,
            config.timing.silence,
            config.timing.proof
        ),
        (15, 60, 10)
    );
}

#[test]
fn a_minimal_file_takes_the_enrollment_defaults_and_its_store() {
    let config = parsed(MINIMAL).unwrap();
    assert_eq!(config.store.kind, StoreKind::Memory);
    assert_eq!(
        (config.limits.enroll_requests, config.limits.enroll_refusals),
        (10, 3)
    );
    let t = &config.timing;
    assert_eq!(
        (t.enroll_request, t.enroll_window, t.enroll_block),
        (300, 600, 3600)
    );
    assert_eq!((t.enroll_reveal, t.enroll_outcome), (60, 600));
    assert_eq!(config.limits.enroll_requests_per_device, 5);
    assert_eq!((t.computers_wait, config.limits.computers_held), (25, 8));
}

#[test]
fn a_held_request_for_the_computers_is_bounded_above_zero() {
    let zero = MINIMAL.replace(
        "store = { kind = \"memory\" }\n",
        "store = { kind = \"memory\" }\n[timing]\ncomputers_wait = 0\n",
    );
    assert!(parsed(&zero).is_err());
    let none = MINIMAL.replace(
        "store = { kind = \"memory\" }\n",
        "store = { kind = \"memory\" }\n[limits]\ncomputers_held = 0\n",
    );
    assert!(parsed(&none).is_err());
}

#[test]
fn the_store_is_named_and_read_strictly() {
    let without = MINIMAL.replace("store = { kind = \"memory\" }\n", "");
    assert_eq!(parsed(&without).err(), Some("unread"));
    let postgres = MINIMAL.replace(
        "kind = \"memory\"",
        "kind = \"postgres\", max_connections = 4, acquire_timeout = 2",
    );
    let config = parsed(&postgres).unwrap();
    assert_eq!(config.store.kind, StoreKind::Postgres);
    assert_eq!(
        (config.store.max_connections, config.store.acquire_timeout),
        (Some(4), Some(2))
    );
    assert_eq!(
        parsed(&MINIMAL.replace("\"memory\"", "\"disk\"")).err(),
        Some("unread")
    );
    assert_eq!(
        parsed(&format!("{MINIMAL}[limits]\nenroll_requests = 0\n")).err(),
        Some("limits: enrollment requests, per device, and refusals above zero")
    );
}

#[test]
fn each_wrong_value_is_named() {
    let with = |from: &str, to: &str| parsed(&MINIMAL.replace(from, to)).err();
    assert!(
        with(
            "https://code.localix.ai/relay",
            "http://code.localix.ai/relay"
        )
        .unwrap()
        .starts_with("url")
    );
    assert!(
        with("127.0.0.1:9464", "0.0.0.0:9464")
            .unwrap()
            .starts_with("metrics_bind")
    );
    assert!(with("[\"localixd\"]", "[]").unwrap().starts_with("clients"));
    assert!(
        with("localix.ai\"\nurl", "localix.ai/\"\nurl")
            .unwrap()
            .contains("slash")
    );
    assert_eq!(
        parsed(&format!("{MINIMAL}[timing]\nping = 60\n")).err(),
        Some("timing: ping above zero and below silence")
    );
    assert_eq!(
        parsed(&format!("{MINIMAL}extra = 1\n")).err(),
        Some("unread")
    );
    assert!(
        parsed(&MINIMAL.replace(
            "https://code.localix.ai/relay",
            "http://127.0.0.1:8080/relay"
        ))
        .is_ok()
    );
}

#[test]
fn the_command_line_names_the_file_or_the_migration() {
    let args = |a: &[&str]| command_from(a.iter().map(|s| (*s).to_owned()));
    assert_eq!(
        args(&["--config", "relay.toml"]).unwrap(),
        Command::Serve("relay.toml".into())
    );
    assert_eq!(args(&["migrate"]).unwrap(), Command::Migrate);
    assert!(args(&[]).is_err());
    assert!(args(&["migrate", "--config", "relay.toml"]).is_err());
}

#[test]
fn a_url_with_a_slash_at_its_end_is_named() {
    let ended = MINIMAL.replace(
        "https://code.localix.ai/relay",
        "https://code.localix.ai/relay/",
    );
    assert!(parsed(&ended).err().unwrap().starts_with("url"));
}

#[test]
fn pages_name_their_own_client_and_the_origins_served() {
    assert!(parsed(MINIMAL).unwrap().pages.is_empty());
    let with = |pages: &str| parsed(&format!("{MINIMAL}\n[[pages]]\n{pages}"));
    let good = with(
        "client = \"localix-web\"\norigins = [\"https://code.localix.ai\", \"http://127.0.0.1:5310\"]",
    )
    .unwrap();
    assert_eq!(good.pages[0].client, "localix-web");
    assert_eq!(good.pages[0].origins.len(), 2);
    for bad in [
        "client = \"localixd\"\norigins = [\"https://code.localix.ai\"]",
        "client = \"localix-web\"\norigins = []",
        "client = \"localix-web\"\norigins = [\"https://code.localix.ai/\"]",
        "client = \"localix-web\"\norigins = [\"https://code.localix.ai/relay\"]",
        "client = \"localix-web\"\norigins = [\"http://example.com\"]",
        "client = \"\"\norigins = [\"https://code.localix.ai\"]",
    ] {
        assert!(with(bad).unwrap_err().starts_with("pages"), "{bad}");
    }
    assert_eq!(with("client = \"localix-web\"").unwrap_err(), "unread");
    assert_eq!(
        with("client = \"a\"\norigins = [\"https://a.example\"]\nother = 1").unwrap_err(),
        "unread"
    );
}

#[test]
fn the_app_s_own_page_is_a_page_origin() {
    let with = |origins: &str| {
        parsed(&format!(
            "{MINIMAL}\n[[pages]]\nclient = \"localix-web\"\norigins = [{origins}]"
        ))
    };
    // `https://tauri.localhost` on Android, `tauri://localhost` on macOS.
    let app = with("\"https://tauri.localhost\", \"tauri://localhost\"").unwrap();
    assert_eq!(app.pages[0].origins.len(), 2);
    // That one origin alone: no path, no other host, never a private-use scheme.
    for bad in [
        "\"tauri://localhost/\"",
        "\"tauri://example.com\"",
        "\"ai.localix.code:\"",
    ] {
        assert!(with(bad).unwrap_err().starts_with("pages"), "{bad}");
    }
}

#[test]
fn each_pages_client_names_its_own_origins_once() {
    let two = |second: &str| {
        let first = "[[pages]]\nclient = \"code-web\"\norigins = [\"https://code.localix.ai\"]";
        parsed(&format!("{MINIMAL}\n{first}\n[[pages]]\n{second}"))
    };
    let good = two("client = \"localix-web\"\norigins = [\"https://tauri.localhost\"]").unwrap();
    assert_eq!(good.pages.len(), 2);
    let twice = two("client = \"code-web\"\norigins = [\"https://tauri.localhost\"]");
    assert!(twice.unwrap_err().starts_with("pages: each client once"));
    let shared = two("client = \"localix-web\"\norigins = [\"https://code.localix.ai\"]");
    assert!(shared.unwrap_err().starts_with("pages: each client once"));
    let table = parsed(&format!(
        "{MINIMAL}\n[pages]\nclient = \"code-web\"\norigins = [\"https://a.b\"]"
    ));
    assert_eq!(table.err(), Some("unread"));
}

#[test]
fn issuer_and_trusted_proxies_are_validated_strictly() {
    for bad in [
        "https://",
        "https://id.localix.ai?x=1",
        "https://user@id.localix.ai",
        "http://id.localix.ai",
    ] {
        let cfg = MINIMAL.replace("https://id.localix.ai", bad);
        assert!(parsed(&cfg).unwrap_err().contains("issuer"), "{bad}");
    }
    for good in [
        "http://[::1]",
        "http://[::1]:8080",
        "https://id.localix.ai/realms/Code",
    ] {
        let cfg = MINIMAL.replace("https://id.localix.ai", good);
        assert!(parsed(&cfg).is_ok(), "{good}");
    }
    let with_proxies = format!("{MINIMAL}trusted_proxies = [\"127.0.0.1\", \"10.0.0.0/8\"]\n");
    assert_eq!(parsed(&with_proxies).unwrap().trusted_proxies.len(), 2);
    let bad_proxy = format!("{MINIMAL}trusted_proxies = [\"not-a-cidr\"]\n");
    assert!(
        parsed(&bad_proxy)
            .unwrap_err()
            .starts_with("trusted_proxies")
    );
}

#[test]
fn mcp_resources_are_validated_strictly() {
    let ok = format!("{MINIMAL}[mcp]\nresources = [\"https://mcp.localix.ai/computer\"]\n");
    assert_eq!(
        parsed(&ok).unwrap().mcp.resources,
        vec!["https://mcp.localix.ai/computer"]
    );
    let dup = format!(
        "{MINIMAL}[mcp]\nresources = [\"https://mcp.localix.ai/computer\", \"https://mcp.localix.ai/computer\"]\n"
    );
    assert!(parsed(&dup).unwrap_err().starts_with("mcp.resources"));
    let same = format!("{MINIMAL}[mcp]\nresources = [\"https://code.localix.ai/relay\"]\n");
    assert!(parsed(&same).unwrap_err().starts_with("mcp.resources"));
    let bad = format!("{MINIMAL}[mcp]\nresources = [\"http://mcp.localix.ai/computer\"]\n");
    assert!(parsed(&bad).unwrap_err().starts_with("mcp.resources"));
}
