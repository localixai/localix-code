//! Tests of `bundle`: which program is an app's, and which bundle is a temporary one.

use super::{of, temporary};
use std::path::Path;

#[test]
fn the_program_of_a_bundle_names_it_and_any_other_names_none() {
    let exe = Path::new("/Applications/Localix Code.app/Contents/MacOS/localix-code");
    assert_eq!(of(exe), Some(Path::new("/Applications/Localix Code.app")));
    assert_eq!(of(Path::new("/x/Contents/MacOS/localix-code")), None);
    assert_eq!(of(Path::new("localix-code")), None);
}

#[test]
fn an_app_on_a_disk_image_or_translocated_is_not_in_place() {
    assert!(temporary(Path::new(
        "/Volumes/Localix Code/Localix Code.app"
    )));
    assert!(temporary(Path::new(
        "/private/var/folders/x/AppTranslocation/ABC/d/Localix Code.app"
    )));
    assert!(!temporary(Path::new("/Applications/Localix Code.app")));
    assert!(!temporary(Path::new(
        "/Users/me/Applications/Localix Code.app"
    )));
}
