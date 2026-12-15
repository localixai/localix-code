//! Tests of what the keeper fetches, against a folder on disk: no test reaches the network.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::time::Duration;

use super::*;
use crate::platform::macos::keeper::run::tests::folder;

const MOST: Duration = Duration::from_secs(20);

#[test]
fn a_short_answer_is_read_as_text_and_a_missing_one_says_why() {
    let dir = folder("text");
    std::fs::write(dir.join("latest"), "0.8.0\n").unwrap();
    let url = format!("file://{}/latest", dir.display());
    assert_eq!(text(&url, &dir, MOST).unwrap(), "0.8.0\n");
    let missing = text(&format!("file://{}/none", dir.display()), &dir, MOST).unwrap_err();
    assert!(missing.contains("/none was not fetched: "), "{missing}");
    assert!(!missing.contains("curl: "), "{missing}");
    // A longer answer than a version is refused, and nothing of the asking is left behind.
    std::fs::write(dir.join("long"), "x".repeat(TEXT_MOST + 1)).unwrap();
    let long = text(&format!("file://{}/long", dir.display()), &dir, MOST).unwrap_err();
    assert!(long.contains("was not fetched"), "{long}");
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 2);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_file_is_fetched_whole_and_a_failed_one_leaves_nothing() {
    let dir = folder("file");
    let bytes: Vec<u8> = (0..300_000u32).map(|n| (n % 251) as u8).collect();
    std::fs::write(dir.join("archive"), &bytes).unwrap();
    let to = dir.join("fetched");
    file(&format!("file://{}/archive", dir.display()), &to, MOST).unwrap();
    assert_eq!(std::fs::read(&to).unwrap(), bytes);
    // One that is not there: an error, and no file half written, not even the one before.
    assert!(file(&format!("file://{}/none", dir.display()), &to, MOST).is_err());
    assert!(!to.exists());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn an_address_is_read_only_the_way_it_names() {
    // A plain HTTP address is refused before anything is asked of it.
    let dir = folder("refused");
    let refused = text("http://127.0.0.1:9/latest", &dir, Duration::from_secs(3)).unwrap_err();
    assert!(refused.to_lowercase().contains("protocol"), "{refused}");
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
    let asked = asked("https://dl.localix.ai/localixd/latest", &dir.join("x"));
    let after = |flag: &str| {
        let at = asked.iter().position(|arg| arg == flag).unwrap();
        asked[at + 1].clone()
    };
    assert_eq!(after("--proto"), "=https");
    assert_eq!(after("--proto-redir"), "=https");
    assert_eq!(after("--user-agent"), "localix-code");
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn plain_http_is_read_only_where_the_asker_allows_it() {
    let file = std::path::Path::new("/tmp/x");
    let protocol = |url: &str, plain_http: bool| {
        let reach = Reach {
            plain_http,
            most_bytes: Some(7),
        };
        let args: Vec<String> = curl(url, file, MOST, reach)
            .get_args()
            .map(|arg| arg.to_string_lossy().into_owned())
            .collect();
        let at = args.iter().position(|arg| arg == "--proto").unwrap();
        assert!(args.windows(2).any(|w| w == ["--max-filesize", "7"]));
        args[at + 1].clone()
    };
    assert_eq!(
        protocol("http://10.0.0.2:8766/manifest.json", true),
        "=http"
    );
    assert_eq!(
        protocol("http://10.0.0.2:8766/manifest.json", false),
        "=https"
    );
    assert_eq!(protocol("https://dl.localix.ai/x", true), "=https");
}
