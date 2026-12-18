//! [`PrivateFiles`]: what it makes is its owner's alone, what it reads is the file it opened.

use std::fs::{self, OpenOptions};
use std::io::{Read as _, Write as _};
use std::path::Path;

use localixd_os::{Native, PrivateFiles as _};

#[test]
fn a_file_made_private_is_its_owners_alone_and_an_ordinary_one_is_not() {
    let dir = tempfile::tempdir().unwrap();
    let private = dir.path().join("private");
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    Native::open_private(&mut options, &private).unwrap();
    assert!(
        Native::is_private(&private),
        "{}",
        Native::describe(&private)
    );

    let ordinary = dir.path().join("ordinary");
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    let file = Native::open_with(&mut options, &ordinary, Native::ORDINARY).unwrap();
    Native::set_access(&file, Native::ORDINARY).unwrap();
    assert!(
        !Native::is_private(&ordinary),
        "{}",
        Native::describe(&ordinary)
    );
    assert_eq!(
        Native::access(&fs::metadata(&ordinary).unwrap()),
        Native::ORDINARY
    );

    Native::make_private(&ordinary).unwrap();
    assert!(
        Native::is_private(&ordinary),
        "{}",
        Native::describe(&ordinary)
    );
    Native::set_access(&file, Native::ORDINARY).unwrap();
    Native::make_file_private(&file).unwrap();
    assert!(
        Native::is_private(&ordinary),
        "{}",
        Native::describe(&ordinary)
    );
}

#[test]
fn folders_are_made_private_once_and_a_second_new_one_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let own = dir.path().join("a").join("own");
    Native::own_folder(&own).unwrap();
    Native::own_folder(&own).unwrap();
    assert!(Native::is_private(&own), "{}", Native::describe(&own));

    let deep = dir.path().join("b").join("deep");
    Native::private_folders(&deep).unwrap();
    Native::private_folders(&deep).unwrap();
    assert!(Native::is_private(&deep), "{}", Native::describe(&deep));

    let new = dir.path().join("new");
    Native::new_private_folder(&new).unwrap();
    assert!(Native::is_private(&new), "{}", Native::describe(&new));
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
    let id = |path: &Path| Native::file_id(path).unwrap();
    assert_ne!(id(&one), id(&other));
    assert_eq!(Native::links(&one).unwrap(), 1);
    assert_eq!(id(&one), Native::entry_id(&one).unwrap());
    assert_eq!(
        id(&one),
        Native::open_file_id(&fs::File::open(&one).unwrap()).unwrap()
    );

    let second = dir.path().join("second");
    fs::hard_link(&one, &second).unwrap();
    assert_eq!(id(&one), id(&second));
    assert_eq!(Native::links(&one).unwrap(), 2);

    let before = id(&one);
    let moved = dir.path().join("moved");
    fs::rename(&one, &moved).unwrap();
    assert_eq!(id(&moved), before, "a rename keeps the file");
}

#[test]
fn a_file_marked_executable_says_so_and_a_text_file_is_not_one() {
    let dir = tempfile::tempdir().unwrap();
    let executable = |path: &Path| Native::is_executable(path, &fs::metadata(path).unwrap());
    let notes = dir.path().join("notes.txt");
    fs::write(&notes, b"words").unwrap();
    assert!(!executable(&notes));

    // A program by the name this system runs one by.
    let name = Native::program_files("program").remove(0);
    let path = dir.path().join(name);
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    let mut file = Native::open_private(&mut options, &path).unwrap();
    file.write_all(b"x").unwrap();
    Native::mark_executable(&path).unwrap();
    assert!(executable(&path));
}

#[test]
fn a_command_is_looked_for_by_the_names_this_system_runs() {
    let names = Native::program_files("tool");
    assert!(
        names.first().is_some_and(|first| first.starts_with("tool")),
        "at least one name: {names:?}"
    );
    assert!(names.iter().all(|name| name.starts_with("tool")));
    // A name tried is the bare one, or the bare one with each extension a program runs by.
    let extensions = Native::program_extensions();
    let tried: Vec<String> = if extensions.is_empty() {
        vec!["tool".to_owned()]
    } else {
        extensions
            .iter()
            .map(|extension| format!("tool.{extension}"))
            .collect()
    };
    assert_eq!(names, tried);
    // A name that has a program's extension already is looked for as it is.
    if extensions.is_empty() || extensions.iter().any(|extension| extension == "cmd") {
        assert_eq!(Native::program_files("tool.cmd"), ["tool.cmd"]);
    }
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

#[test]
fn a_file_and_a_folder_open_to_read_and_say_which_they_are() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("file");
    fs::write(&file, b"read").unwrap();
    let mut read = String::new();
    let mut opened = Native::open_to_read(&file).unwrap();
    opened.read_to_string(&mut read).unwrap();
    assert_eq!(read, "read");
    assert!(opened.metadata().unwrap().is_file());
    let folder = Native::open_to_read(dir.path()).unwrap();
    assert!(folder.metadata().unwrap().is_dir());
}

#[test]
fn a_link_to_a_folder_is_removed_as_a_link_and_the_folder_stays() {
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path().join("folder");
    fs::create_dir(&folder).unwrap();
    fs::write(folder.join("inside"), b"kept").unwrap();
    let link = dir.path().join("link");
    Native::link_folder(&folder, &link).unwrap();
    Native::unlink(&link).unwrap();
    assert!(fs::symlink_metadata(&link).is_err());
    assert_eq!(fs::read(folder.join("inside")).unwrap(), b"kept");
}

#[test]
fn a_link_inside_a_folder_reads_as_its_file_after_the_folder_moves_and_takes_no_name_twice() {
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path().join("build");
    fs::create_dir_all(folder.join("lib")).unwrap();
    fs::create_dir(folder.join("bin")).unwrap();
    fs::write(folder.join("lib").join("cli.js"), b"the script").unwrap();
    let at = folder.join("bin").join("cli");
    let wrote = Native::link_inside(Path::new("../lib/cli.js"), &at, &folder, 1024).unwrap();
    assert!(wrote == 0 || wrote == 10, "a link, or a copy of the file");
    assert!(Native::link_inside(Path::new("../lib/cli.js"), &at, &folder, 1024).is_err());
    let moved = dir.path().join("moved");
    fs::rename(&folder, &moved).unwrap();
    assert_eq!(
        fs::read(moved.join("bin").join("cli")).unwrap(),
        b"the script"
    );
}

#[test]
fn open_regular_nofollow_reads_files_and_refuses_links_and_folders() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("plain.txt");
    fs::write(&file, b"hello").unwrap();
    let (mut opened, meta) = Native::open_regular_nofollow(&file).unwrap().unwrap();
    assert_eq!(meta.len(), 5);
    let mut text = String::new();
    opened.read_to_string(&mut text).unwrap();
    assert_eq!(text, "hello");
    assert!(Native::open_regular_nofollow(dir.path()).unwrap().is_none());
    let link = dir.path().join("link.txt");
    Native::link_folder(dir.path(), &dir.path().join("dir-link")).unwrap();
    assert!(
        Native::open_regular_nofollow(&dir.path().join("dir-link"))
            .unwrap()
            .is_none()
    );
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&file, &link).unwrap();
        assert!(Native::open_regular_nofollow(&link).unwrap().is_none());
        let fifo = dir.path().join("pipe");
        assert!(
            std::process::Command::new("mkfifo")
                .arg(&fifo)
                .status()
                .unwrap()
                .success()
        );
        assert!(Native::open_regular_nofollow(&fifo).unwrap().is_none());
    }
    #[cfg(not(unix))]
    let _ = link;
    let missing = Native::open_regular_nofollow(&dir.path().join("missing")).unwrap_err();
    assert_eq!(missing.kind(), std::io::ErrorKind::NotFound);
}
