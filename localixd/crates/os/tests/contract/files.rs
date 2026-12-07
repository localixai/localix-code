//! [`PrivateFiles`]: what it makes is its owner's alone, what it reads is the file it opened.

use std::fs::{self, OpenOptions};
use std::io::{Read as _, Write as _};

use localixd_os::{Native, PrivateFiles as _};

#[test]
fn a_file_made_private_is_its_owners_alone_and_an_ordinary_one_is_not() {
    let dir = tempfile::tempdir().unwrap();
    let private = dir.path().join("private");
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    Native::open_private(&mut options, &private).unwrap();
    assert!(Native::is_private(&fs::metadata(&private).unwrap()));

    let ordinary = dir.path().join("ordinary");
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    let file = Native::open_with(&mut options, &ordinary, Native::ORDINARY).unwrap();
    Native::set_access(&file, Native::ORDINARY).unwrap();
    let meta = fs::metadata(&ordinary).unwrap();
    assert!(!Native::is_private(&meta), "{}", Native::describe(&meta));
    assert_eq!(Native::access(&meta), Native::ORDINARY);

    Native::make_private(&ordinary).unwrap();
    assert!(Native::is_private(&fs::metadata(&ordinary).unwrap()));
    Native::set_access(&file, Native::ORDINARY).unwrap();
    Native::make_file_private(&file).unwrap();
    assert!(Native::is_private(&file.metadata().unwrap()));
}

#[test]
fn folders_are_made_private_once_and_a_second_new_one_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let own = dir.path().join("a").join("own");
    Native::own_folder(&own).unwrap();
    Native::own_folder(&own).unwrap();
    assert!(Native::is_private(&fs::metadata(&own).unwrap()));

    let deep = dir.path().join("b").join("deep");
    Native::private_folders(&deep).unwrap();
    Native::private_folders(&deep).unwrap();
    assert!(Native::is_private(&fs::metadata(&deep).unwrap()));

    let new = dir.path().join("new");
    Native::new_private_folder(&new).unwrap();
    assert!(Native::is_private(&fs::metadata(&new).unwrap()));
    let again = Native::new_private_folder(&new).unwrap_err();
    assert_eq!(again.kind(), std::io::ErrorKind::AlreadyExists);
}

#[test]
fn a_read_at_an_offset_leaves_the_cursor_where_it_was() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("text");
    fs::write(&path, b"0123456789").unwrap();
    let mut file = fs::File::open(&path).unwrap();
    let mut into = [0_u8; 4];
    assert_eq!(Native::read_at(&file, &mut into, 3).unwrap(), 4);
    assert_eq!(&into, b"3456");
    assert_eq!(Native::read_at(&file, &mut into, 10).unwrap(), 0, "the end");
    let mut rest = String::new();
    file.read_to_string(&mut rest).unwrap();
    assert_eq!(rest, "0123456789", "the cursor did not move");
}

#[test]
fn a_file_is_the_same_by_any_name_and_another_file_is_not() {
    let dir = tempfile::tempdir().unwrap();
    let (one, other) = (dir.path().join("one"), dir.path().join("other"));
    fs::write(&one, b"1").unwrap();
    fs::write(&other, b"2").unwrap();
    let id = |path: &std::path::Path| Native::file_id(&fs::metadata(path).unwrap());
    assert_ne!(id(&one), id(&other));
    assert_eq!(Native::links(&fs::metadata(&one).unwrap()), 1);

    let second = dir.path().join("second");
    fs::hard_link(&one, &second).unwrap();
    assert_eq!(id(&one), id(&second));
    assert_eq!(Native::links(&fs::metadata(&one).unwrap()), 2);

    let before = id(&one);
    let moved = dir.path().join("moved");
    fs::rename(&one, &moved).unwrap();
    assert_eq!(id(&moved), before, "a rename keeps the file");
}

#[test]
fn a_file_marked_executable_says_so() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("program");
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    let mut file = Native::open_private(&mut options, &path).unwrap();
    file.write_all(b"x").unwrap();
    assert!(!Native::is_executable(&fs::metadata(&path).unwrap()));
    Native::mark_executable(&path).unwrap();
    assert!(Native::is_executable(&fs::metadata(&path).unwrap()));
}

#[test]
fn a_linked_folder_is_reached_by_its_new_name() {
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path().join("folder");
    fs::create_dir(&folder).unwrap();
    fs::write(folder.join("inside"), b"here").unwrap();
    let link = dir.path().join("link");
    Native::link_folder(&folder, &link).unwrap();
    assert_eq!(fs::read(link.join("inside")).unwrap(), b"here");
}
