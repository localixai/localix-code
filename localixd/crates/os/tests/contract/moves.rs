//! [`CheckedPaths::move_new`]: an entry moves to a free name whole, and a name taken is refused
//! with what is there left as it was.

use localixd_os::{CheckedPaths as _, Native};

use super::checked::real;

#[test]
fn a_file_and_a_folder_move_to_a_free_name() {
    let dir = tempfile::tempdir().unwrap();
    let work = real(dir.path());
    let (file, moved) = (work.join("a.txt"), work.join("b.txt"));
    std::fs::write(&file, "mine").unwrap();
    Native::move_new(&file, &moved).unwrap();
    assert!(!file.exists());
    assert_eq!(std::fs::read_to_string(&moved).unwrap(), "mine");
    let folder = work.join("src");
    std::fs::create_dir_all(folder.join("deep")).unwrap();
    std::fs::write(folder.join("deep").join("x.rs"), "x").unwrap();
    Native::move_new(&folder, &work.join("source")).unwrap();
    assert!(work.join("source").join("deep").join("x.rs").is_file());
}

#[test]
fn a_name_taken_is_refused_and_what_is_there_kept() {
    let dir = tempfile::tempdir().unwrap();
    let work = real(dir.path());
    let (mine, theirs) = (work.join("mine.txt"), work.join("theirs.txt"));
    std::fs::write(&mine, "mine").unwrap();
    std::fs::write(&theirs, "theirs").unwrap();
    let error = Native::move_new(&mine, &theirs).unwrap_err();
    assert_eq!(error.kind(), std::io::ErrorKind::AlreadyExists);
    assert_eq!(std::fs::read_to_string(&theirs).unwrap(), "theirs");
    assert_eq!(std::fs::read_to_string(&mine).unwrap(), "mine");
    std::fs::create_dir(work.join("dir")).unwrap();
    let error = Native::move_new(&mine, &work.join("dir")).unwrap_err();
    assert_eq!(error.kind(), std::io::ErrorKind::AlreadyExists);
}
