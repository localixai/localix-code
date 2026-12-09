//! [`Trash`]: an entry sent to the trash of the home an environment names leaves its place whole
//! (a folder with what it holds, a second of the same name beside the first), and nothing there
//! is said so. On Windows the trash is the system's Recycle Bin whatever the environment says.

use std::collections::BTreeMap;

use localixd_os::{Native, Places as _, Trash as _};

/// An environment naming `home` as the person's home by every variable this system reads it from.
fn naming(home: &std::path::Path) -> BTreeMap<String, String> {
    let home = home.to_string_lossy().into_owned();
    (Native::home_variables().iter())
        .map(|name| ((*name).to_owned(), home.clone()))
        .collect()
}

#[test]
fn a_file_and_a_folder_with_what_it_holds_leave_their_place() {
    let (home, work) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let env = naming(home.path());
    let file = work.path().join("notes.txt");
    std::fs::write(&file, "kept for later").unwrap();
    Native::trash(&file, &env).unwrap();
    assert!(!file.exists());
    std::fs::write(&file, "a second of that name").unwrap();
    Native::trash(&file, &env).unwrap();
    assert!(!file.exists(), "a second of one name goes beside the first");
    let folder = work.path().join("drafts");
    std::fs::create_dir_all(folder.join("deep")).unwrap();
    std::fs::write(folder.join("deep").join("a.md"), "a").unwrap();
    Native::trash(&folder, &env).unwrap();
    assert!(!folder.exists());
}

#[test]
fn nothing_there_is_said_so() {
    let (home, work) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let error = Native::trash(&work.path().join("none"), &naming(home.path())).unwrap_err();
    assert_eq!(error.kind(), std::io::ErrorKind::NotFound);
}
