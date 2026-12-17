//! `files/copy`'s bounds on the machine (S6): an entry it must not open (a named pipe, which a
//! read would wait on forever) or one past its depth or number of entries is refused before
//! anything is written, and a plain folder still comes whole.

use localixd_fs::entries::copy_entry;
use localixd_fs::{COPY_DEPTH, COPY_ENTRIES, Error};

use super::Folder;

#[test]
fn a_folder_with_its_files_and_links_comes_whole() {
    let folder = Folder::new();
    folder.write("from/a.txt", "a");
    folder.write("from/inner/b.txt", "b");
    std::os::unix::fs::symlink("a.txt", folder.at("from/to-a")).unwrap();
    copy_entry(&folder.path, &folder.at("from"), &folder.at("copy")).unwrap();
    assert_eq!(
        std::fs::read_to_string(folder.at("copy/inner/b.txt")).unwrap(),
        "b"
    );
    let link = std::fs::read_link(folder.at("copy/to-a")).unwrap();
    assert_eq!(link.to_str(), Some("a.txt"), "a link comes as a link");
}

#[test]
fn a_named_pipe_inside_is_refused_before_anything_is_written() {
    let folder = Folder::new();
    folder.write("from/a.txt", "a");
    let pipe = folder.at("from/pipe");
    let made = std::process::Command::new("mkfifo")
        .arg(&pipe)
        .status()
        .unwrap();
    assert!(made.success());
    let refused = copy_entry(&folder.path, &folder.at("from"), &folder.at("copy")).unwrap_err();
    assert!(
        matches!(refused, Error::NotAFile { ref path } if *path == pipe),
        "{refused:?}"
    );
    assert!(!folder.at("copy").exists(), "nothing is written");
}

#[test]
fn a_folder_deeper_than_the_bound_is_refused_whole() {
    let folder = Folder::new();
    let deep = (0..=COPY_DEPTH).map(|_| "d").collect::<Vec<_>>().join("/");
    folder.write(&format!("from/{deep}/end.txt"), "end");
    let refused = copy_entry(&folder.path, &folder.at("from"), &folder.at("copy")).unwrap_err();
    assert!(
        matches!(refused, Error::Io { op: "copy", .. }),
        "{refused:?}"
    );
    assert!(!folder.at("copy").exists(), "nothing is written");
}

#[test]
fn a_folder_of_more_entries_than_the_bound_is_refused_whole() {
    let folder = Folder::new();
    std::fs::create_dir(folder.at("from")).unwrap();
    for n in 0..COPY_ENTRIES {
        std::fs::write(folder.at(&format!("from/{n}")), "").unwrap();
    }
    let refused = copy_entry(&folder.path, &folder.at("from"), &folder.at("copy")).unwrap_err();
    assert!(
        matches!(refused, Error::Io { op: "copy", .. }),
        "{refused:?}"
    );
    assert!(!folder.at("copy").exists(), "nothing is written");
}
