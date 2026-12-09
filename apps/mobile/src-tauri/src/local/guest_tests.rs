//! Tests of the files written into a server's system and of what is read back from it.

use super::*;

#[test]
fn the_phones_resolvers_go_first_then_public_ones_three_at_most() {
    let phone = vec![
        "192.168.1.1".to_owned(),
        " fe80::1 ".to_owned(),
        "dns.example".to_owned(),
    ];
    assert_eq!(
        resolv_conf(&phone),
        "nameserver 192.168.1.1\nnameserver fe80::1\nnameserver 1.1.1.1\n"
    );
    assert_eq!(resolv_conf(&[]), "nameserver 1.1.1.1\nnameserver 8.8.8.8\n");
    let same = vec!["8.8.8.8".to_owned()];
    assert_eq!(
        resolv_conf(&same),
        "nameserver 8.8.8.8\nnameserver 1.1.1.1\n"
    );
}

#[test]
fn the_opener_writes_aside_and_renames_into_the_watched_folder() {
    let script = opener();
    assert!(script.starts_with("#!/bin/sh\n"));
    assert!(script.contains("dir=/var/lib/localix-code/open\n"));
    assert!(script.contains("mv \"$file\" \"$dir/${file##*/.}\""));
}

#[test]
fn only_a_web_address_is_opened() {
    assert_eq!(
        opened("https://claude.ai/oauth?x=1\n").as_deref(),
        Some("https://claude.ai/oauth?x=1")
    );
    assert_eq!(
        opened("http://localhost:1455/x").as_deref(),
        Some("http://localhost:1455/x")
    );
    assert_eq!(opened("file:///etc/passwd"), None);
    assert_eq!(opened("javascript:alert(1)"), None);
    assert_eq!(opened("https://a b"), None);
    assert_eq!(opened(""), None);
}

#[test]
fn the_bundle_keeps_only_the_pem_blocks() {
    let android =
        "-----BEGIN CERTIFICATE-----\nAAA\n-----END CERTIFICATE-----\nCertificate:\n  Data: ...\n";
    let two = "junk\n-----BEGIN CERTIFICATE-----\nBBB\n-----END CERTIFICATE-----\n-----BEGIN CERTIFICATE-----\nCCC\n";
    assert_eq!(
        ca_bundle([android, two]),
        "-----BEGIN CERTIFICATE-----\nAAA\n-----END CERTIFICATE-----\n\
         -----BEGIN CERTIFICATE-----\nBBB\n-----END CERTIFICATE-----\n"
    );
}

#[test]
fn the_token_is_the_line_after_localixd_says_it_is_shown() {
    let said = "added d_7f3a with profile owner; its token, shown only now:\nlxd_abc123\nconnect: 127.0.0.1:7787 with \"Authorization: Bearer <token>\"\n";
    assert_eq!(token_of(said).as_deref(), Some("lxd_abc123"));
    assert_eq!(token_of("added d_1; its token, shown only now:\n\n"), None);
    assert_eq!(token_of("error: no such profile\n"), None);
}

#[test]
fn a_line_reads_without_terminal_codes() {
    assert_eq!(plain("\u{1b}[1;32mOpen\u{1b}[0m this"), "Open this");
    assert_eq!(plain("10%\r50%\r"), "50%");
    assert_eq!(
        plain("\u{1b}]8;;https://x\u{7}link\u{1b}]8;;\u{1b}\\"),
        "link"
    );
    assert_eq!(plain("a\u{7}b\tc"), "ab\tc");
}

#[test]
fn every_stand_in_has_its_text() {
    for name in FAKE_PROC {
        assert!(
            fake_proc(name).is_some_and(|text| text.ends_with('\n')),
            "{name}"
        );
    }
    assert_eq!(fake_proc("cpuinfo"), None);
}

#[test]
fn serve_listens_on_loopback_for_the_page() {
    assert_eq!(
        daemon_toml(40123),
        "# Written by Localix Code at each start: the port the app connects to.\n\
         [listen]\nsocket = true\ntcp = \"127.0.0.1:40123\"\n\
         allowed_origins = [\"http://tauri.localhost\"]\n"
    );
}

#[test]
fn the_harnesses_pass_each_key_the_app_offers() {
    for (name, _) in KEYS {
        assert!(HARNESSES.contains(&format!("\"{name}\"")), "{name}");
    }
    assert!(HARNESSES.contains("extends = \"claude-acp\""));
}

#[test]
fn codex_runs_outside_its_own_sandbox_on_a_phone() {
    let fresh = codex_config(None).unwrap_or_default();
    assert!(fresh.contains("sandbox_mode = \"danger-full-access\""));
    // A person's own file keeps everything, with the line put first, where top-level keys go.
    let own = "model = \"gpt-5\"\n\n[profiles.x]\nmodel = \"o3\"\n";
    let kept = codex_config(Some(own)).unwrap_or_default();
    assert!(kept.starts_with("# Written by Localix Code"));
    assert!(kept.ends_with(own));
    // A file that already says how Codex is sandboxed is left alone.
    assert_eq!(codex_config(Some("sandbox_mode = \"read-only\"\n")), None);
}

#[test]
fn the_system_can_unpack_what_the_registry_gives() {
    // localixd unpacks an agent's zip archive from the ACP registry with unzip.
    assert!(TOOLS.contains(" unzip "));
}

#[test]
fn the_update_installs_every_tool_the_system_is_prepared_with() {
    // A tool added to the list after a server was made (unzip, for zip archives) reaches it.
    let listed = |line: &str| {
        let from = line.find("install -y ").map(|at| at + "install -y ".len());
        let rest = from.map_or("", |at| &line[at..]);
        rest.split(" && ")
            .next()
            .unwrap_or("")
            .split(' ')
            .map(str::to_owned)
            .collect::<Vec<_>>()
    };
    assert!(listed(TOOLS).contains(&"unzip".to_owned()));
    assert_eq!(listed(UPGRADE), listed(TOOLS));
    assert!(UPGRADE.contains("apt-get upgrade -y"));
}

#[test]
fn an_install_cut_short_is_finished_before_apt_runs_again() {
    // A person who closes the app while packages unpack leaves dpkg half done, and apt then refuses
    // every run until it is finished: Retry, Repair and the update would fail for good.
    for line in [TOOLS, UPGRADE] {
        let finish = line.find("dpkg --configure -a");
        let apt = line.find("apt-get update");
        assert!(
            matches!((finish, apt), (Some(f), Some(a)) if f < a),
            "{line}"
        );
        let apt = apt.unwrap_or_default();
        assert!(
            line[..apt].contains("--force-confold"),
            "keeps a changed config, asks nothing"
        );
    }
}
