//! Tests of an update made ready, against a zipped bundle in a folder on disk: no test reaches
//! the network.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::path::Path;
use std::sync::Mutex;

use super::*;
use crate::platform::macos::keeper::run::tests::folder;

/// A bundle's `Info.plist` naming `identifier` at `version`.
fn plist(identifier: &str, version: &str) -> String {
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>{identifier}</string>
<key>CFBundleShortVersionString</key><string>{version}</string>
</dict></plist>
"#
    )
}

/// A zipped `Localix Code.app` of `identifier` at `version` published in `dir` as `name`, and
/// its release as the manifest names it (a `file://` address, read as the keeper reads one).
pub(crate) fn published(dir: &Path, name: &str, identifier: &str, version: &str) -> AppRelease {
    let made = dir.join(format!("made-{name}"));
    let contents = made.join(BUNDLE).join("Contents");
    std::fs::create_dir_all(contents.join("MacOS")).unwrap();
    std::fs::write(contents.join("Info.plist"), plist(identifier, version)).unwrap();
    std::fs::write(
        contents.join("MacOS/app"),
        format!("#!/bin/sh\necho {version}\n"),
    )
    .unwrap();
    let archive = dir.join(name);
    let bundle = made.join(BUNDLE);
    let zip = [
        "-c".as_ref(),
        "-k".as_ref(),
        "--keepParent".as_ref(),
        bundle.as_os_str(),
        archive.as_os_str(),
    ];
    run("/usr/bin/ditto", &zip).unwrap();
    AppRelease {
        version: version.to_owned(),
        code: None,
        url: format!("file://{}", archive.display()),
        size: std::fs::metadata(&archive).unwrap().len(),
        sha256: sha256(&archive).unwrap(),
        min: None,
    }
}

fn anyone(_: &Path) -> Result<(), String> {
    Ok(())
}

fn no_one(_: &Path) -> Result<(), String> {
    Err("it is not signed as Localix Code is".into())
}

#[test]
fn a_published_bundle_is_fetched_checked_and_unpacked() {
    let dir = folder("stage-whole");
    let release = published(&dir, "app.zip", IDENTIFIER, "0.2.0");
    let heard = Mutex::new(Vec::new());
    let told = |got: u64| heard.lock().unwrap().push(got);
    let app = stage(&release, Reach::default(), &dir.join("u"), anyone, &told).unwrap();
    assert_eq!(app, staged(&dir.join("u")));
    assert_eq!(info(&app, "CFBundleShortVersionString").unwrap(), "0.2.0");
    assert_eq!(heard.lock().unwrap().last(), Some(&release.size));
    assert!(
        !staging(&dir.join("u")).join("app.zip").exists(),
        "the archive goes"
    );
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_bundle_whose_digest_is_not_the_published_one_is_refused_and_leaves_nothing() {
    let dir = folder("stage-digest");
    let mut release = published(&dir, "app.zip", IDENTIFIER, "0.2.0");
    release.sha256 = "0".repeat(64);
    let refused = stage(&release, Reach::default(), &dir.join("u"), anyone, &|_| {});
    assert_eq!(
        refused,
        Err("app.zip does not match its published checksum".to_owned())
    );
    assert!(!staging(&dir.join("u")).exists());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_bundle_that_is_not_the_release_named_or_not_trusted_is_refused() {
    let dir = folder("stage-other");
    let mut older = published(&dir, "old.zip", IDENTIFIER, "0.1.0");
    older.version = "0.2.0".to_owned();
    let refused = stage(&older, Reach::default(), &dir.join("u"), anyone, &|_| {});
    assert!(refused.is_err_and(|why| why.contains("says it is 0.1.0")));
    let other = published(&dir, "other.zip", "ai.localix.other", "0.2.0");
    let refused = stage(&other, Reach::default(), &dir.join("u"), anyone, &|_| {});
    assert!(refused.is_err_and(|why| why.contains("another app")));
    let whole = published(&dir, "app.zip", IDENTIFIER, "0.2.0");
    let refused = stage(&whole, Reach::default(), &dir.join("u"), no_one, &|_| {});
    assert!(refused.is_err_and(|why| why.contains("not signed")));
    assert!(!staging(&dir.join("u")).exists());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn an_archive_that_reaches_outside_its_folder_is_refused() {
    assert_eq!(
        inside("Localix Code.app/\nLocalix Code.app/Contents/\n"),
        Ok(())
    );
    assert!(inside("Localix Code.app/../../evil\n").is_err());
    assert!(inside("/Applications/evil.app/\n").is_err());
}
