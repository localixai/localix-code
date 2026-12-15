//! The kept secrets: what is written is read back after a new start, the file is the app's
//! alone and holds only sealed text in its versioned shape, a forgotten name is gone from the
//! file, a plain file of the first shape is sealed as it is read, a file another phone sealed
//! reads as nothing kept, and nothing but a session's few short names is taken.

use std::fs;
use std::io;
use std::os::unix::fs::PermissionsExt as _;

use super::{FILE, Seal, VERSION, read, write};
use crate::local::scratch::Scratch;

/// A stand-in for the phone's keystore: each phone's key is its `id`; sealed text is the text
/// reversed behind that id, which only the same id opens.
struct Keystore(&'static str);

impl Seal for Keystore {
    fn seal(&self, plain: &str) -> io::Result<String> {
        Ok(format!(
            "{}:{}",
            self.0,
            plain.chars().rev().collect::<String>()
        ))
    }

    fn open(&self, sealed: &str) -> io::Result<String> {
        let rest = sealed
            .strip_prefix(self.0)
            .and_then(|rest| rest.strip_prefix(':'))
            .ok_or_else(|| io::Error::other("another key"))?;
        Ok(rest.chars().rev().collect())
    }
}

/// A keystore that cannot seal (a phone whose keystore fails).
struct Broken;

impl Seal for Broken {
    fn seal(&self, _: &str) -> io::Result<String> {
        Err(io::Error::other("no keystore"))
    }

    fn open(&self, _: &str) -> io::Result<String> {
        Err(io::Error::other("no keystore"))
    }
}

const PHONE: Keystore = Keystore("phone-a");

#[test]
fn kept_outlives_a_start_and_is_the_apps_alone() -> io::Result<()> {
    let scratch = Scratch::new("kept")?;
    let path = scratch.path().join(FILE);
    assert!(read(&path, &PHONE)?.is_empty());
    write(&path, "localix.web.refresh", Some("rt_1"), &PHONE)?;
    write(
        &path,
        "localix.web.signin",
        Some("{\"state\":\"s\"}"),
        &PHONE,
    )?;
    let kept = read(&path, &PHONE)?;
    assert_eq!(
        kept.get("localix.web.refresh").map(String::as_str),
        Some("rt_1")
    );
    assert_eq!(kept.len(), 2);
    assert_eq!(fs::metadata(&path)?.permissions().mode() & 0o777, 0o600);
    Ok(())
}

#[test]
fn the_file_is_versioned_and_holds_only_sealed_text() -> io::Result<()> {
    let scratch = Scratch::new("kept-sealed")?;
    let path = scratch.path().join(FILE);
    write(&path, "localix.web.refresh", Some("rt_secret"), &PHONE)?;
    let text = fs::read_to_string(&path)?;
    assert!(!text.contains("rt_secret"), "{text}");
    let file: serde_json::Value = serde_json::from_str(&text).map_err(io::Error::other)?;
    assert_eq!(file["version"], VERSION);
    assert!(
        file["sealed"]
            .as_str()
            .is_some_and(|s| s.starts_with("phone-a:"))
    );
    Ok(())
}

#[test]
fn a_plain_file_is_read_once_and_written_back_sealed() -> io::Result<()> {
    let scratch = Scratch::new("kept-plain")?;
    let path = scratch.path().join(FILE);
    fs::write(&path, r#"{"localix.web.refresh":"rt_old","version":"x"}"#)?;
    let kept = read(&path, &PHONE)?;
    assert_eq!(
        kept.get("localix.web.refresh").map(String::as_str),
        Some("rt_old")
    );
    assert_eq!(kept.get("version").map(String::as_str), Some("x"));
    let text = fs::read_to_string(&path)?;
    assert!(!text.contains("rt_old"), "{text}");
    assert_eq!(fs::metadata(&path)?.permissions().mode() & 0o777, 0o600);
    assert_eq!(read(&path, &PHONE)?, kept);
    Ok(())
}

#[test]
fn a_plain_file_stays_readable_when_the_keystore_fails() -> io::Result<()> {
    let scratch = Scratch::new("kept-broken")?;
    let path = scratch.path().join(FILE);
    fs::write(&path, r#"{"localix.web.refresh":"rt_old"}"#)?;
    assert_eq!(read(&path, &Broken)?.len(), 1);
    assert!(write(&path, "n", Some("v"), &Broken).is_err());
    assert_eq!(read(&path, &PHONE)?.len(), 1);
    Ok(())
}

#[test]
fn a_file_sealed_on_another_phone_holds_nothing() -> io::Result<()> {
    let scratch = Scratch::new("kept-copied")?;
    let path = scratch.path().join(FILE);
    write(
        &path,
        "localix.web.refresh",
        Some("rt_1"),
        &Keystore("phone-b"),
    )?;
    assert!(read(&path, &PHONE)?.is_empty());
    assert!(!path.exists());
    write(&path, "localix.web.refresh", Some("rt_2"), &PHONE)?;
    assert_eq!(read(&path, &PHONE)?.len(), 1);
    Ok(())
}

#[test]
fn a_shape_of_another_version_holds_nothing() -> io::Result<()> {
    let scratch = Scratch::new("kept-version")?;
    let path = scratch.path().join(FILE);
    fs::write(&path, r#"{"version":3,"sealed":"phone-a:}{"}"#)?;
    assert!(read(&path, &PHONE)?.is_empty());
    Ok(())
}

#[test]
fn a_forgotten_name_leaves_the_file() -> io::Result<()> {
    let scratch = Scratch::new("kept-forget")?;
    let path = scratch.path().join(FILE);
    write(&path, "localix.web.refresh", Some("rt_secret"), &PHONE)?;
    write(&path, "localix.web.refresh", None, &PHONE)?;
    assert!(read(&path, &PHONE)?.is_empty());
    Ok(())
}

#[test]
fn only_a_sessions_few_short_names_are_kept() -> io::Result<()> {
    let scratch = Scratch::new("kept-limits")?;
    let path = scratch.path().join(FILE);
    for bad in ["", "../x", "a b", &"n".repeat(65)] {
        assert!(
            write(&path, bad, Some("v"), &PHONE).is_err(),
            "{bad:?} was taken"
        );
    }
    assert!(write(&path, "big", Some(&"v".repeat(16 * 1024 + 1)), &PHONE).is_err());
    for at in 0..16 {
        write(&path, &format!("n{at}"), Some("v"), &PHONE)?;
    }
    assert!(write(&path, "n16", Some("v"), &PHONE).is_err());
    assert_eq!(read(&path, &PHONE)?.len(), 16);
    Ok(())
}
