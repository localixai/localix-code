//! The way to the daemon's own folder, read on a real disk.

#![allow(clippy::unwrap_used, reason = "test code: a failure is the test's")]

use std::os::unix::fs::symlink;

use super::*;

#[test]
fn every_link_on_the_way_is_a_place_by_the_real_folder_it_is_in() {
    let dir = tempfile::tempdir().unwrap();
    let root = Native::real(dir.path()).unwrap();
    std::fs::create_dir_all(root.join("disk/people/me/dots/state")).unwrap();
    symlink("disk/people", root.join("home")).unwrap();
    symlink("dots", root.join("disk/people/me/kept")).unwrap();
    symlink("../me/kept/state", root.join("disk/people/me/.localixd")).unwrap();
    let own = Own::new(&root.join("home/me/.localixd"));
    let me = root.join("disk/people/me");
    let expected = [
        me.join("dots/state"),
        root.join("home"),
        me.join(".localixd"),
        me.join("kept"),
    ];
    assert_eq!(own.places().collect::<Vec<_>>(), expected);
    assert!(own.holds(&me.join(".localixd/access.toml")));
    assert!(own.holds(&me.join(".LOCALIXD")));
    assert!(!own.holds(&me) && !own.holds(&me.join(".localixd2")));
    assert!(own.is_in(&me) && own.is_in(&me.join("kept")));
    assert!(!own.is_in(&me.join("notes")));
}

#[test]
fn a_folder_with_no_link_or_links_without_end_is_a_place_all_the_same() {
    let dir = tempfile::tempdir().unwrap();
    let root = Native::real(dir.path()).unwrap();
    let plain = root.join("new/.localixd");
    let own = Own::new(&plain);
    assert_eq!(own.places().collect::<Vec<_>>(), [plain]);
    symlink("round", root.join("round")).unwrap();
    assert!(Own::new(&root.join("round")).holds(&root.join("round")));
}
