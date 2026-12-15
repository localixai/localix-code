//! Tests of where localixd is found: the order of the places, a copy too old passed over, the
//! newest copy of its own home, which copy the app keeps up to date, and the version it says.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use super::*;
use crate::platform::macos::keeper::run::tests::folder;

fn file(path: &Path) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, "").unwrap();
}

#[test]
fn the_places_are_the_login_path_then_local_bin_then_the_newest_kept_copy() {
    let root = folder("localixd-places");
    let home = root.join("home");
    // An empty folder in the PATH is none: never a `localixd` of the app's own folder.
    let path = std::env::join_paths([root.join("login"), "".into(), root.join("nowhere")]).unwrap();
    let kept = bins(&home);
    for version in ["0.1.0", "0.2.0", "0.10.0"] {
        file(&kept.join(format!("localixd-{version}")));
    }
    // What is not a whole version, or not a file, is no copy.
    file(&kept.join(".localixd-0.9.0.1234"));
    file(&kept.join("localixd-0.11"));
    std::fs::create_dir_all(kept.join("localixd-0.12.0")).unwrap();
    assert_eq!(
        places(Some(&path), Some(&home)),
        vec![
            (root.join("login/localixd"), Origin::Path),
            (root.join("nowhere/localixd"), Origin::Path),
            (home.join(".local/bin/localixd"), Origin::LocalBin),
            (kept.join("localixd-0.10.0"), Origin::Kept),
        ]
    );
    // Without the login shell's PATH, only the home's places: never the app's own PATH.
    assert_eq!(places(None, Some(&home)).len(), 2);
    // With the home's own link, the link: a daemon started through it follows it to the next
    // version.
    std::os::unix::fs::symlink("localixd-0.2.0", own_link(&kept)).unwrap();
    assert_eq!(
        places(None, Some(&home))[1],
        (own_link(&kept), Origin::Kept)
    );
    assert_eq!(places(None, None), vec![]);
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn the_first_copy_there_is_used_and_one_too_old_counts_as_missing() {
    let root = folder("localixd-first");
    let (login, local) = (
        root.join("login/localixd"),
        root.join("home/.local/bin/localixd"),
    );
    let kept = bins(&root.join("home"));
    let newest = kept.join("localixd-0.2.0");
    let places = || {
        vec![
            (login.clone(), Origin::Path),
            (local.clone(), Origin::LocalBin),
            (newest.clone(), Origin::Kept),
        ]
    };
    let needs = Version(0, 1, 0);
    let says = |old: &'static str| {
        move |program: &Path| match program.to_str() {
            Some(name) if name.ends_with(old) => Version::read("0.0.9"),
            _ => Version::read("0.2.0"),
        }
    };
    assert_eq!(first(places(), Some(&kept), needs, says("none")), None);
    file(&newest);
    file(&login);
    let found = first(places(), Some(&kept), needs, says("none")).unwrap();
    assert_eq!((found.program, found.from), (login.clone(), Origin::Path));
    // The login PATH's copy is older than the chat needs: the next one there is used.
    let found = first(places(), Some(&kept), needs, says("login/localixd")).unwrap();
    assert_eq!(found.program, newest);
    assert_eq!(found.version, Some(Version(0, 2, 0)));
    // A copy whose version does not read is the person's own build, and used as it is.
    let found = first(places(), Some(&kept), needs, |_| None).unwrap();
    assert_eq!((found.program, found.version), (login, None));
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn only_a_copy_in_the_home_of_localixd_is_kept_up_to_date() {
    let root = folder("localixd-kept");
    let kept = bins(&root.join("home"));
    let copy = kept.join("localixd-0.1.0");
    file(&copy);
    let other = root.join("npm/localixd");
    file(&other);
    let link = root.join("home/.local/bin/localixd");
    std::fs::create_dir_all(link.parent().unwrap()).unwrap();
    std::os::unix::fs::symlink(&copy, &link).unwrap();
    assert!(is_kept(&copy, &kept));
    assert!(is_kept(&link, &kept));
    assert!(!is_kept(&other, &kept));
    // Found on the PATH through the link: still the copy the app keeps.
    let found = first(
        vec![(link, Origin::Path)],
        Some(&kept),
        Version(0, 1, 0),
        |_| Version::read("0.1.0"),
    );
    assert_eq!(found.unwrap().from, Origin::Kept);
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn the_version_is_the_last_word_said_and_read_once_per_file() {
    assert_eq!(said("0.1.0\n"), Some(Version(0, 1, 0)));
    assert_eq!(said("localixd 0.2.3"), Some(Version(0, 2, 3)));
    assert_eq!(said(""), None);
    assert_eq!(said("localixd dev"), None);
    let root = folder("localixd-versions");
    let program = root.join("localixd");
    let counted = root.join("asked");
    let script = format!(
        "#!/bin/sh\necho x >> '{}'\necho \"localixd 0.3.0\"\n",
        counted.display()
    );
    std::fs::write(&program, script).unwrap();
    let mut mode = std::fs::metadata(&program).unwrap().permissions();
    std::os::unix::fs::PermissionsExt::set_mode(&mut mode, 0o755);
    std::fs::set_permissions(&program, mode).unwrap();
    let versions = Versions::default();
    assert_eq!(versions.of(&program), Some(Version(0, 3, 0)));
    assert_eq!(versions.of(&program), Some(Version(0, 3, 0)));
    assert_eq!(
        std::fs::read_to_string(&counted).unwrap().lines().count(),
        1
    );
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn where_a_copy_is_from_never_repeats_the_path_shown_after_it() {
    // Settings draws "<words>: <path>", so words naming the copy's folder say it twice.
    for origin in [Origin::Named, Origin::Path, Origin::LocalBin, Origin::Kept] {
        assert!(
            !origin.words().contains("/"),
            "{origin:?} says a path: {}",
            origin.words()
        );
    }
    assert_eq!(Origin::LocalBin.words(), "your own copy");
}
