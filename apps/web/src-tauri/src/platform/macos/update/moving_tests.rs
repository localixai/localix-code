//! Tests of where an app opened from its disk image goes, in folders of the test's own.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::os::unix::fs::PermissionsExt as _;

use super::*;
use crate::platform::macos::keeper::run::tests::folder;

#[test]
fn it_goes_to_the_first_applications_that_takes_it_or_to_the_one_that_has_it() {
    let dir = folder("moving-goal");
    let (all, own) = (dir.join("all"), dir.join("own"));
    std::fs::create_dir_all(&all).unwrap();
    let folders = [all.clone(), own.clone()];
    assert_eq!(goal(&folders), Some(all.join(BUNDLE)));
    assert!(!own.exists(), "a folder nothing goes to is not made");
    // A person who is no administrator has a folder of their own, made where there is none.
    std::fs::set_permissions(&all, std::fs::Permissions::from_mode(0o555)).unwrap();
    assert_eq!(goal(&folders), Some(own.join(BUNDLE)));
    std::fs::set_permissions(&all, std::fs::Permissions::from_mode(0o755)).unwrap();
    // The one they have stays where they have it: never two.
    std::fs::create_dir_all(own.join(BUNDLE)).unwrap();
    assert_eq!(goal(&folders), Some(own.join(BUNDLE)));
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_copy_that_is_not_ours_is_put_nowhere_and_leaves_nothing() {
    let dir = folder("moving-foreign");
    let app = dir.join("image").join(BUNDLE);
    std::fs::create_dir_all(app.join("Contents")).unwrap();
    let to = dir.join("Applications");
    let why = moved(&app, std::slice::from_ref(&to)).unwrap_err();
    assert!(why.contains("not signed"), "{why}");
    assert_eq!(std::fs::read_dir(&to).unwrap().count(), 0);
    std::fs::remove_dir_all(dir).unwrap();
}
