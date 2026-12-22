//! Programs that would run whatever a registry entry's arguments name: known by name or by the
//! system's own folder, and never taken as an agent.

use super::entries::entry_with;
use super::tree::{Tree, link, text};
use super::{argv, found, machine};
use localixd_registry::{DetectMachine, Entry, How, Platform, detect_with};
use serde_json::json;

/// A build running `cmd` with `args`.
fn build_with(cmd: &str, args: &[&str]) -> Entry {
    entry_with(
        &json!({ "darwin-aarch64": { "archive": "https://e.example/a.tgz", "cmd": cmd, "args": args } }),
        None,
        None,
    )
}

#[test]
fn a_general_program_that_runs_its_arguments_is_no_agent_whatever_version_its_name_has() {
    for name in [
        "python3",
        "python3.12",
        "python3.13t",
        "python3.12-intel64",
        "perl5.34",
        "tclsh8.5",
        "node@22",
        "Python3",
        "run-parts",
        "systemd-run",
        "ts-node",
        "json_xs",
        "json_xs5.34",
        "par.pl",
        "par5.34.pl",
        "perl5.36-x86_64-linux-gnu",
        "ssh-copy-id",
        "systemd-inhibit",
        "systemd-cat",
        "systemd-nspawn",
        "linux32",
        "linux64",
        "i386",
        "x86_64",
        "ld.so",
        "ld-linux-x86-64.so.2",
        "xvfb-run",
        "vim.tiny",
        "apt-get",
        "run-one",
        "rundll32",
        "regsvr32",
        "gpg-connect-agent",
        "run-with-aspell",
        "run-mailcap",
        "gdb-multiarch",
        "lxc-execute",
        "git-shell",
        "gtk-launch",
        "x86_64-linux-gnu-gcc",
        "x86_64-linux-gnu-gcc-13",
        "aarch64-linux-gnu-g++-14",
        "arm-linux-gnueabihf-gcc",
        "x86_64-w64-mingw32-gcc-13-posix",
    ] {
        let entry = build_with(&format!("./{name}"), &["-c", "print(1)"]);
        let path = format!("/opt/bin/{name}");
        assert_eq!(
            found(&[entry], vec![(path, text("build"))], "/opt/bin"),
            vec![],
            "{name}"
        );
    }
}

#[test]
fn a_command_that_leads_to_a_general_program_is_no_agent() {
    let spec = vec![
        (
            "/usr/local/bin/example-agent".to_owned(),
            link("/opt/python/python3.12"),
        ),
        ("/opt/python/python3.12".to_owned(), text("build")),
    ];
    let entry = build_with("./example-agent", &["-c", "print(1)"]);
    assert_eq!(found(&[entry], spec, "/usr/local/bin"), vec![]);
}

#[test]
fn an_agent_named_after_a_general_program_with_more_beside_it_is_found() {
    for name in ["python-agent", "node-agent-2", "env0-agent", "bash2agent"] {
        let path = format!("/opt/bin/{name}");
        assert_eq!(
            found(
                &[build_with(&format!("./{name}"), &["acp"])],
                vec![(path.clone(), text("build"))],
                "/opt/bin"
            ),
            vec![(argv(&[&path, "acp"]), How::Binary)],
            "{name}"
        );
    }
}

/// Nobody installs an agent where only macOS writes, so whatever is there runs something else,
/// known by name or not; `/usr/local` beside it is a person's.
#[test]
fn a_program_of_macos_itself_is_no_agent_whatever_its_name() {
    let entry = || build_with("./some-tool", &["acp"]);
    for folder in ["/usr/bin", "/bin", "/usr/sbin", "/sbin", "/USR/bin"] {
        let path = format!("{folder}/some-tool");
        assert_eq!(
            found(&[entry()], vec![(path, text("build"))], folder),
            vec![],
            "{folder}"
        );
    }
    let linked = vec![
        (
            "/usr/local/bin/some-tool".to_owned(),
            link("/usr/bin/some-tool"),
        ),
        ("/usr/bin/some-tool".to_owned(), text("build")),
    ];
    assert_eq!(found(&[entry()], linked, "/usr/local/bin"), vec![]);
    let own = vec![("/usr/local/bin/some-tool".to_owned(), text("build"))];
    assert_eq!(
        found(&[entry()], own, "/usr/local/bin"),
        vec![(argv(&["/usr/local/bin/some-tool", "acp"]), How::Binary)]
    );
}

/// On Linux the same folder is where a person's package manager installs an agent.
#[test]
fn an_agent_in_linuxs_usr_bin_is_found() {
    let entry = entry_with(
        &json!({ "linux-x86_64": { "archive": "https://e.example/a.tgz", "cmd": "./some-tool" } }),
        None,
        None,
    );
    let mut tree = Tree::new(vec![("/usr/bin/some-tool".to_owned(), text("build"))], &[]);
    let machine = DetectMachine {
        platform: Some(Platform::LinuxX86_64),
        ..machine("/usr/bin", &[])
    };
    let found = detect_with(&[entry], &machine, |read| tree.answer(read));
    assert_eq!(found.len(), 1);
}
