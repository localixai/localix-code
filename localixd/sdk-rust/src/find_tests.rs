//! Where localixd is looked for, in folders made for it.
#![cfg(unix)]

use super::{Origin, Version, newest, path_in, places, within};
use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

#[test]
fn a_version_is_three_numbers() {
    for text in ["0.16.0", "v0.16.0", "0.16.0+4089808-1794411590"] {
        assert_eq!(Version::read(text), Some(Version(0, 16, 0)), "{text}");
    }
    assert_eq!(Version(0, 16, 0).to_string(), "0.16.0");
    assert!(Version(0, 1, 9) < Version(0, 1, 10));
    assert!(Version(0, 1, 99) < Version(0, 2, 0));
    assert!(Version(0, 99, 99) < Version(1, 0, 0));
    for text in [
        "",
        "1.2",
        "1.2.3.4",
        "1.2.x",
        "v",
        "latest",
        "1.-2.3",
        "+1.2.3",
        "1..3",
        "0.2.0-next.1",
    ] {
        assert_eq!(Version::read(text), None, "{text}");
    }
}

#[test]
fn the_persons_path_comes_first_then_the_installers_places() {
    let home = tempfile::tempdir().unwrap();
    let bins = home.path().join(".localixd/bin");
    std::fs::create_dir_all(&bins).unwrap();
    let copy = |name: &str| std::fs::write(bins.join(name), "").unwrap();
    for name in [
        "localixd-0.9.0",
        "localixd-0.16.0",
        ".localixd-0.17.0",
        "localixd-next",
        "localixd-v0.18.0",
        "localixd-0.19",
    ] {
        copy(name);
    }
    let found = |path: &str| places(Some(path.as_ref()), Some(home.path()));
    let expected = |kept: &str| {
        vec![
            (PathBuf::from("/a/localixd"), Origin::Path),
            (PathBuf::from("/b/localixd"), Origin::Path),
            (home.path().join(".local/bin/localixd"), Origin::LocalBin),
            (bins.join(kept), Origin::Kept),
        ]
    };
    assert_eq!(found("/a::/b"), expected("localixd-0.16.0"));
    // Once there is a link, it is the way in: what it is pointed at next replaces the daemon.
    copy("localixd");
    assert_eq!(found("/a:/b"), expected("localixd"));
    assert_eq!(newest(&bins).unwrap().0, Version(0, 16, 0));
    assert_eq!(places(None, None), vec![]);
}

#[test]
fn the_path_is_read_past_a_greeting() {
    let said = "Welcome!\n__LOCALIX_PATH__/usr/bin:/bin__LOCALIX_PATH__\n";
    assert_eq!(path_in(said), Some("/usr/bin:/bin".into()));
    assert_eq!(path_in("Welcome!"), None);
}

#[test]
fn a_shell_that_never_answers_is_ended() {
    let sh = |line: &str| {
        let mut command = Command::new("/bin/sh");
        command.args(["-c", line]);
        command
    };
    let said = within(sh("echo said; exit 3"), Duration::from_secs(10));
    assert_eq!(said.as_deref(), Some("said\n"));
    let began = std::time::Instant::now();
    assert_eq!(
        within(sh("exec sleep 30"), Duration::from_millis(100)),
        None
    );
    assert!(began.elapsed() < Duration::from_secs(10));
}
