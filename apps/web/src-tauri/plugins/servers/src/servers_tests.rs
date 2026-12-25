//! Tests of the servers' records on disk.

use std::fs;
use std::io;
use std::os::unix::fs::PermissionsExt;

use super::*;
use crate::scratch::Scratch;

#[test]
fn a_new_server_is_kept_with_its_name() -> io::Result<()> {
    let scratch = Scratch::new("servers")?;
    let shelf = Shelf::new(scratch.path());
    let first = shelf.create("  ", 7)?;
    assert_eq!(first.name, "This phone");
    assert_eq!(first.id.len(), 6);
    let second = shelf.create("Work", 7)?;
    assert_ne!(first.id, second.id, "the same seed still gives a free id");
    let mut both = vec![first.clone(), second.clone()];
    both.sort_by(|a, b| a.id.cmp(&b.id));
    assert_eq!(shelf.list(), both);
    let third = shelf.create("", 99)?;
    assert_eq!(third.name, "This phone 3");
    assert_eq!(shelf.read(&first.id), Some(first));
    Ok(())
}

#[test]
fn a_record_of_an_older_app_with_its_agents_still_reads() -> io::Result<()> {
    let scratch = Scratch::new("older")?;
    let shelf = Shelf::new(scratch.path());
    fs::create_dir_all(shelf.dir("abcdef"))?;
    let kept = r#"{"id":"abcdef","name":"Old","agents":["llx","claude"],"port":7001}"#;
    fs::write(shelf.dir("abcdef").join("server.json"), kept)?;
    assert_eq!(shelf.list().first().and_then(|r| r.port), Some(7001));
    Ok(())
}

#[test]
fn a_record_that_does_not_read_is_passed_over() -> io::Result<()> {
    let scratch = Scratch::new("broken")?;
    let shelf = Shelf::new(scratch.path());
    fs::create_dir_all(shelf.dir("abcdef"))?;
    fs::write(shelf.dir("abcdef").join("server.json"), "{not json")?;
    let kept = shelf.create("Kept", 1)?;
    fs::create_dir_all(shelf.dir("aaaaaa"))?;
    let other = Record {
        id: "zzzzzz".into(),
        name: "x".into(),
        port: None,
    };
    fs::write(
        shelf.dir("aaaaaa").join("server.json"),
        serde_json::to_string(&other).unwrap_or_default(),
    )?;
    assert_eq!(shelf.list(), vec![kept]);
    Ok(())
}

#[test]
fn a_step_marked_is_done_and_an_older_localixd_is_not() -> io::Result<()> {
    let scratch = Scratch::new("marks")?;
    let shelf = Shelf::new(scratch.path());
    let id = shelf.create("x", 3)?.id;
    for step in [Step::System, Step::Localixd] {
        assert!(!shelf.is_done(&id, step));
        shelf.mark(&id, step, Taken::Whole)?;
        assert!(shelf.is_done(&id, step));
        fs::write(shelf.dir(&id).join("done").join(step.mark()), "older")?;
    }
    assert!(shelf.is_done(&id, Step::System), "the person's own by now");
    assert!(!shelf.is_done(&id, Step::Localixd));
    shelf.mark(&id, Step::Localixd, Taken::Later)?;
    assert!(
        !shelf.is_done(&id, Step::Localixd),
        "put off: the next start takes it again"
    );
    shelf.unmark(&id)?;
    shelf.mark(&id, Step::Localixd, Taken::Later)?;
    assert!(!shelf.is_done(&id, Step::Localixd), "after a repair too");
    assert!(!shelf.is_done(&id, Step::System));
    Ok(())
}

#[test]
fn secrets_are_the_apps_alone() -> io::Result<()> {
    let scratch = Scratch::new("secrets")?;
    let shelf = Shelf::new(scratch.path());
    let id = shelf.create("x", 4)?.id;
    shelf.put_secret(&id, "token", b"lxd_1")?;
    assert_eq!(shelf.secret(&id, "token").as_deref(), Some("lxd_1"));
    let mode = fs::metadata(shelf.dir(&id).join("token"))?
        .permissions()
        .mode();
    assert_eq!(mode & 0o777, 0o600);
    assert_eq!(shelf.secret(&id, "other"), None);
    Ok(())
}

#[test]
fn removing_frees_everything_even_read_only_folders() -> io::Result<()> {
    let scratch = Scratch::new("remove")?;
    let shelf = Shelf::new(scratch.path());
    let id = shelf.create("x", 5)?.id;
    let locked = shelf.root(&id).join("usr");
    fs::create_dir_all(&locked)?;
    fs::write(locked.join("big"), vec![0u8; 4096])?;
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o555))?;
    let freed = shelf.remove(&id)?;
    assert!(freed >= 4096);
    assert!(!shelf.dir(&id).exists());
    assert!(shelf.list().is_empty());
    Ok(())
}

/// Nothing an app may do makes a file of its own undeletable on Linux, so the Mac's own flag does.
#[cfg(target_os = "macos")]
#[test]
fn a_removal_that_fails_leaves_the_server_on_the_list() -> io::Result<()> {
    let scratch = Scratch::new("remove-fails")?;
    let shelf = Shelf::new(scratch.path());
    let id = shelf.create("x", 5)?.id;
    // Many beside it, so the record's place among them is no matter of luck.
    let held: Vec<_> = (0..20)
        .map(|n| shelf.dir(&id).join(n.to_string()))
        .collect();
    let flag = |flag: &str| {
        std::process::Command::new("/usr/bin/chflags")
            .arg(flag)
            .args(&held)
            .status()
    };
    for file in &held {
        fs::write(file, "kept")?;
    }
    flag("uchg")?;
    let removed = shelf.remove(&id);
    flag("nouchg")?;
    assert!(removed.is_err());
    assert_eq!(shelf.list().len(), 1, "no list shows what is left of it");
    shelf.remove(&id)?;
    assert!(!shelf.dir(&id).exists());
    Ok(())
}

#[test]
fn invalid_or_traversing_ids_are_refused() -> io::Result<()> {
    let scratch = Scratch::new("traversal")?;
    let shelf = Shelf::new(scratch.path());
    let sentinel = scratch.path().join("kept.json");
    fs::write(&sentinel, "secret")?;
    for bad in [
        "../kept.json",
        "..",
        "/etc/passwd",
        "abc",
        "ABCDEF",
        "12345g",
    ] {
        assert!(!valid_id(bad));
        assert!(shelf.read(bad).is_none());
        let unknown = shelf.known(bad).map_err(|error| error.to_string());
        assert_eq!(unknown, Err("no such server".to_owned()));
        assert!(shelf.secret(bad, "token").is_none());
        assert!(matches!(
            shelf.remove(bad),
            Err(err) if err.kind() == io::ErrorKind::InvalidInput
        ));
        assert!(matches!(
            shelf.put_secret(bad, "token", b"x"),
            Err(err) if err.kind() == io::ErrorKind::InvalidInput
        ));
    }
    assert!(sentinel.exists(), "sentinel file must remain untouched");
    Ok(())
}
