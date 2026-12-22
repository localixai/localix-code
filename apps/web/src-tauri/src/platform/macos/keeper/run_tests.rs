//! Tests of a program run within a deadline, and the folder each keeper test works in: under the
//! temporary folder, never the person's home.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::process::Command;
use std::time::Duration;

use super::*;

/// A folder of this test's own, empty, under the temporary folder.
pub(crate) fn folder(name: &str) -> std::path::PathBuf {
    let dir =
        std::env::temp_dir().join(format!("localix-code-keeper-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir.canonicalize().unwrap()
}

#[test]
fn a_run_that_fails_says_its_last_line_and_a_late_one_is_stopped() {
    let mut fails = Command::new("/bin/sh");
    fails.args(["-c", "echo first >&2; echo last >&2; exit 3"]);
    let why = within(fails, Duration::from_secs(10), &|| {}).unwrap_err();
    assert_eq!(why, "sh failed: last");
    let mut late = Command::new("/bin/sleep");
    late.arg("5");
    let why = within(late, Duration::from_millis(200), &|| {}).unwrap_err();
    assert_eq!(why, "sleep did not end within 0s");
    let mut ends = Command::new("/usr/bin/true");
    ends.arg("x");
    assert_eq!(within(ends, Duration::from_secs(10), &|| {}), Ok(()));
}

#[test]
fn what_a_run_printed_is_read_by_way_of_a_file_of_the_persons_alone() {
    let sh = |line: &str| {
        let mut command = Command::new("/bin/sh");
        command.args(["-c", line]);
        said(command, Duration::from_secs(10))
    };
    // The mode of the file it writes to.
    assert_eq!(sh("stat -f %Lp <&1"), Ok("600\n".to_owned()));
    let failed = sh("echo half; echo why >&2; exit 1");
    assert_eq!(failed, Err("sh failed: why".to_owned()));
}

#[test]
fn each_token_is_new() {
    assert_ne!(token(), token());
}
