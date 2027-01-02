//! Tests of where this app is and of an update put in its place, in a folder of the test's own.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use super::*;
use crate::platform::macos::keeper::run::tests::folder;

#[test]
fn the_bundle_is_read_from_its_program_path() {
    let exe = Path::new("/Applications/Localix Code.app/Contents/MacOS/localix-code");
    assert_eq!(
        bundle_of(exe),
        Some(Path::new("/Applications/Localix Code.app"))
    );
    assert_eq!(bundle_of(Path::new("/usr/local/bin/localix-code")), None);
    assert!(temporary(Path::new(
        "/Volumes/Localix Code/Localix Code.app"
    )));
    assert!(temporary(Path::new(
        "/private/var/folders/x/AppTranslocation/y/d/Localix Code.app"
    )));
    assert!(!temporary(Path::new("/Applications/Localix Code.app")));
}

/// A build signed on a person's own Mac looked like a release until the update was put in its
/// place, and then said that it did not update, again at each try.
#[test]
fn only_an_app_with_the_ticket_of_a_release_takes_its_updates() {
    let app = folder("place-released").join("Localix Code.app");
    std::fs::create_dir_all(app.join("Contents/_CodeSignature")).unwrap();
    std::fs::write(app.join("Contents/_CodeSignature/CodeResources"), "").unwrap();
    assert!(!released(&app), "signed, and no release");
    std::fs::write(app.join("Contents/CodeResources"), "ticket").unwrap();
    assert!(released(&app));
    assert!(!takes_updates(), "the tests' own program is in no bundle");
    std::fs::remove_dir_all(app.parent().unwrap()).unwrap();
}

#[test]
fn an_update_takes_the_place_whole_and_the_old_waits_aside() {
    let dir = folder("place-swap");
    let place = dir.join("Apps/Localix Code.app");
    std::fs::create_dir_all(place.join("Contents")).unwrap();
    std::fs::write(place.join("Contents/v"), "old").unwrap();
    let staged = dir.join("staging/Localix Code.app");
    std::fs::create_dir_all(staged.join("Contents")).unwrap();
    std::fs::write(staged.join("Contents/v"), "new").unwrap();
    swap(&staged, &place).unwrap();
    assert_eq!(
        std::fs::read_to_string(place.join("Contents/v")).unwrap(),
        "new"
    );
    let old = aside(&place);
    assert_eq!(old, dir.join("Apps/Localix Code.app.old"));
    assert_eq!(
        std::fs::read_to_string(old.join("Contents/v")).unwrap(),
        "old"
    );
    assert!(!staged.exists());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn an_app_goes_where_there_was_none() {
    let dir = folder("place-first");
    let staged = dir.join("staging/Localix Code.app");
    std::fs::create_dir_all(&staged).unwrap();
    let place = dir.join("Localix Code.app");
    swap(&staged, &place).unwrap();
    assert!(place.is_dir() && !staged.exists() && !aside(&place).exists());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn an_update_that_is_not_there_leaves_the_app_as_it_was() {
    let dir = folder("place-missing");
    let place = dir.join("Localix Code.app");
    std::fs::create_dir_all(&place).unwrap();
    assert!(swap(&dir.join("none.app"), &place).is_err());
    assert!(place.is_dir());
    assert!(!aside(&place).exists());
    std::fs::remove_dir_all(dir).unwrap();
}
