//! `daemon.toml`: where the daemon listens, the relay it links to, and what it writes back.

use localixd_config::daemon::{DaemonSettings, Host, Terminals};

fn parse(text: &str) -> DaemonSettings {
    DaemonSettings::parse(text).unwrap()
}

#[test]
fn defaults_to_the_socket_alone() {
    let settings = parse("");
    assert!(settings.listen.socket);
    assert_eq!(settings.listen.tcp, None);
    assert_eq!(settings.listen.allowed_origins, []);
    let relay = settings.relay.relay().unwrap();
    assert_eq!(relay.as_str(), "https://code.localix.ai/relay");
}

#[test]
fn takes_a_port_an_allow_list_and_origins_and_refuses_a_name_to_resolve() {
    let settings = parse(
        "[listen]\ntcp = \"127.0.0.1:7787\"\nallowed_origins = [\"http://localhost:5173\"]\n",
    );
    let tcp = settings.listen.tcp.unwrap();
    assert_eq!(
        (tcp.host.to_string(), tcp.port),
        ("127.0.0.1".to_owned(), 7787)
    );
    assert_eq!(
        parse("[listen]\ntcp = \"[::1]:9\"\n")
            .listen
            .tcp
            .unwrap()
            .host,
        Host::Ip("::1".parse().unwrap())
    );
    // A network address reads; whether it is listened on is protected mode's (`listen.rs`).
    let away = parse(
        "[listen]\ntcp = \"0.0.0.0:7787\"\nallow = [\"192.168.1.0/24\", \"10.0.0.5\"]\ninsecure = true\ndoor = \"0.0.0.0:7788\"\n",
    );
    assert!(!away.listen.tcp.unwrap().is_loopback());
    assert_eq!(away.listen.allow.len(), 2);
    assert!(away.listen.insecure);
    assert_eq!(
        away.listen.door.as_ref().map(|d| d.port),
        Some(7788),
        "door survives print and re-parse"
    );
    assert_eq!(parse(&away.print().unwrap()), away);
    let named = DaemonSettings::parse("[listen]\ntcp = \"example.com:7787\"\n").unwrap_err();
    assert!(named.to_string().contains("host:port"), "{named}");
    assert!(DaemonSettings::parse("[listen]\nallow = [\"192.168.1.5/24\"]\n").is_err());
    assert!(DaemonSettings::parse("[listen]\ninsecure = \"yes\"\n").is_err());
    assert!(DaemonSettings::parse("[listen]\nallowed_origins = [\"*\"]\n").is_err());
    assert!(DaemonSettings::parse("[listen]\nport = 1\n").is_err());
}

#[test]
fn a_relay_is_set_turned_off_and_written_back_as_said() {
    let set = parse("[relay]\nurl = \"https://relay.example\"\n");
    assert_eq!(
        set.relay.relay().unwrap().address(),
        "https://relay.example"
    );
    let printed = set.print().unwrap();
    assert!(
        printed.contains("[relay]\nurl = \"https://relay.example\""),
        "{printed}"
    );
    assert_eq!(parse(&printed), set);
    let off = parse("[relay]\nenabled = false\n");
    assert_eq!(off.relay.relay(), None);
    assert_eq!(parse(&off.print().unwrap()), off);
    assert!(!parse("").print().unwrap().contains("[relay]"));
}

#[test]
fn a_machine_admits_by_account_unless_it_says_log() {
    use localixd_contracts::relay::Admission;
    assert_eq!(parse("").relay.admission(), Admission::Account);
    let log = parse("[relay]\nadmission = \"log\"\n");
    assert_eq!(log.relay.admission(), Admission::Log);
    assert_eq!(parse(&log.print().unwrap()), log);
    let account = parse("[relay]\nadmission = \"account\"\n");
    assert_eq!(account.relay.admission(), Admission::Account);
    let bad = "[relay]\nadmission = \"anyone\"\n";
    assert!(DaemonSettings::parse(bad).is_err());
}

#[test]
fn a_relay_is_https_or_http_to_this_machine_with_a_path_or_none() {
    for good in [
        "https://relay.example",
        "https://platform.example/relay",
        "http://127.0.0.1:9",
        "ws://localhost:9",
        "wss://r.example",
    ] {
        let text = format!("[relay]\nurl = \"{good}\"\n");
        assert!(DaemonSettings::parse(&text).is_ok(), "{good}");
    }
    for bad in [
        "http://relay.example",
        "https://relay.example/relay?x",
        "https://relay.example/../relay",
        "ftp://r.example",
        "\"\"",
    ] {
        let text = format!("[relay]\nurl = \"{bad}\"\n");
        assert!(DaemonSettings::parse(&text).is_err(), "{bad}");
    }
    assert!(DaemonSettings::parse("[relay]\nenabled = \"yes\"\n").is_err());
    assert!(DaemonSettings::parse("[relay]\ntoken = \"t\"\n").is_err());
}

/// The `[link]` table of the old pairing is gone: a file that still has one is a broken file.
#[test]
fn a_link_table_is_refused_and_a_broken_file_throws() {
    assert!(DaemonSettings::parse("[link]\nurl = \"wss://a.example/l\"\n").is_err());
    assert!(DaemonSettings::parse("[listen]\nnope = 1\n").is_err());
}

#[test]
fn harnesses_idle_minutes_is_one_minute_to_a_week_and_unset_says_the_daemons_own() {
    assert_eq!(parse("").harnesses.idle_minutes, None);
    let set = parse("[harnesses]\nidle_minutes = 30\n");
    assert_eq!(set.harnesses.idle_minutes.unwrap().millis(), 30 * 60_000);
    assert!(DaemonSettings::parse("[harnesses]\nidle_minutes = 10080\n").is_ok());
    for bad in ["0", "10081", "-1", "1.5", "\"10\""] {
        let text = format!("[harnesses]\nidle_minutes = {bad}\n");
        assert!(DaemonSettings::parse(&text).is_err(), "{bad}");
    }
    assert!(DaemonSettings::parse("[harnesses]\nidle = 10\n").is_err());
}

#[test]
fn harnesses_are_written_only_when_set() {
    assert!(!parse("").print().unwrap().contains("[harnesses]"));
    let set = parse("[harnesses]\nidle_minutes = 30\n");
    let printed = set.print().unwrap();
    assert!(
        printed.contains("[harnesses]\nidle_minutes = 30"),
        "{printed}"
    );
    assert_eq!(parse(&printed), set);
}

#[test]
fn learning_the_harnesses_is_on_unless_said_off_and_written_back_as_said() {
    assert_eq!(parse("").harnesses.learn, None);
    let off = parse("[harnesses]\nlearn = false\n");
    assert_eq!(off.harnesses.learn, Some(false));
    let printed = off.print().unwrap();
    assert!(printed.contains("learn = false"), "{printed}");
    assert_eq!(parse(&printed), off);
    assert!(DaemonSettings::parse("[harnesses]\nlearn = \"no\"\n").is_err());
}

#[test]
fn terminals_limits_are_bounded_unset_say_the_daemons_own_and_are_written_back() {
    let unset = parse("");
    assert_eq!(unset.terminals, Terminals::default());
    assert!(!unset.print().unwrap().contains("[terminals]"));
    let set = parse("[terminals]\nopen = 32\nhistory_lines = 50000\nhistory_mib = 64\n");
    assert_eq!(set.terminals.open.map(u32::from), Some(32));
    assert_eq!(set.terminals.history_lines.map(u32::from), Some(50_000));
    assert_eq!(set.terminals.history_mib.map(u32::from), Some(64));
    let printed = set.print().unwrap();
    assert!(printed.contains("[terminals]\nopen = 32"), "{printed}");
    assert_eq!(parse(&printed), set);
    for bad in [
        "open = 0",
        "open = 257",
        "history_lines = 99",
        "history_lines = 1000001",
        "history_mib = 0",
        "history_mib = 1025",
        "kept = 1",
    ] {
        let text = format!("[terminals]\n{bad}\n");
        assert!(DaemonSettings::parse(&text).is_err(), "{bad}");
    }
}

/// "the sign-in's issuer is the Localix Account unless `[account] issuer` names another, which is
/// https, or http to this machine alone"
#[test]
fn account_issuer_defaults_to_localix_and_refuses_plain_http_elsewhere() {
    let unset = parse("");
    assert_eq!(unset.account.issuer().as_str(), "https://id.localix.ai");
    assert!(!unset.print().unwrap().contains("[account]"));
    let set = parse("[account]\nissuer = \"http://127.0.0.1:8080/\"\n");
    assert_eq!(set.account.issuer().as_str(), "http://127.0.0.1:8080");
    let printed = set.print().unwrap();
    assert!(
        printed.contains("[account]\nissuer = \"http://127.0.0.1:8080\""),
        "{printed}"
    );
    assert_eq!(parse(&printed), set);
    for bad in [
        "issuer = \"http://account.example.com\"",
        "issuer = \"https://account.example.com/?x=1\"",
        "issuer = \"https://user@account.example.com\"",
        "client_id = \"other\"",
    ] {
        let text = format!("[account]\n{bad}\n");
        assert!(DaemonSettings::parse(&text).is_err(), "{bad}");
    }
}
