//! Tests of a Finder drop's places: a file address read as its path, the pasteboard's paths kept
//! only where the page's drop got a file of that name, a path held to the drop's places, and a
//! dropped folder walked (folders before their files) and a file read whole or refused.

#![allow(clippy::unwrap_used)]

use std::path::{Path, PathBuf};

use objc2_foundation::NSString;

use super::walk::{Walked, read, walk};
use super::{allowed, matched};

fn folder(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("localix-web-drop-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir.canonicalize().unwrap()
}

#[test]
fn a_file_address_is_its_path() {
    let path_of = |url: &str| super::path_of(&NSString::from_str(url));
    let path = path_of("file:///Users/a/My%20Notes/caf%C3%A9.txt").unwrap();
    assert_eq!(path, Path::new("/Users/a/My Notes/café.txt"));
    assert_eq!(
        path_of("file:///Users/a/src/").unwrap(),
        Path::new("/Users/a/src")
    );
    assert_eq!(
        path_of("file://localhost/tmp/x").unwrap(),
        Path::new("/tmp/x")
    );
    assert_eq!(path_of("https://example.com/x"), None);
}

#[test]
fn only_the_places_the_page_got_by_name_are_kept_each_once() {
    let paths = vec![
        PathBuf::from("/a/one.txt"),
        PathBuf::from("/a/src"),
        PathBuf::from("/a/stale.png"),
        PathBuf::from("/a/one.txt"),
    ];
    let names = vec!["one.txt".to_owned(), "src".to_owned()];
    assert_eq!(
        matched(paths, &names),
        vec![PathBuf::from("/a/one.txt"), PathBuf::from("/a/src")]
    );
    // A folder alone brings the page no file: every place dropped is its.
    let folder_alone = matched(vec![PathBuf::from("/a/src"), PathBuf::from("/a/src")], &[]);
    assert_eq!(folder_alone, vec![PathBuf::from("/a/src")]);
}

#[test]
fn the_page_reads_only_inside_what_was_dropped() {
    let roots = vec![PathBuf::from("/a/src"), PathBuf::from("/b/one.txt")];
    assert!(allowed(&roots, Path::new("/a/src/lib/x.rs")));
    assert!(allowed(&roots, Path::new("/b/one.txt")));
    assert!(!allowed(&roots, Path::new("/a/srcs/x")));
    assert!(!allowed(&roots, Path::new("/a/src/../secret")));
    assert!(!allowed(&roots, Path::new("/etc/passwd")));
}

#[test]
fn a_folder_is_walked_folders_first_and_a_file_is_read_whole_or_refused() {
    let dir = folder("walk");
    std::fs::create_dir_all(dir.join("src/lib")).unwrap();
    std::fs::write(dir.join("README.md"), "hi").unwrap();
    std::fs::write(dir.join("src/lib/a.rs"), "fn a() {}").unwrap();
    std::os::unix::fs::symlink("/etc", dir.join("away")).unwrap();
    let walked = walk(&dir).unwrap();
    let said: Vec<(&str, bool)> = walked.iter().map(|w| (w.path.as_str(), w.folder)).collect();
    assert_eq!(
        said,
        [
            ("src", true),
            ("README.md", false),
            ("src/lib", true),
            ("src/lib/a.rs", false)
        ]
    );
    assert_eq!(
        walked.get(1),
        Some(&Walked {
            path: "README.md".into(),
            folder: false,
            size: 2
        })
    );
    assert_eq!(read(&dir.join("README.md"), 25).unwrap(), "aGk=");
    let refused = read(&dir.join("src/lib/a.rs"), 4).unwrap_err();
    assert!(refused.ends_with("is over 25 MB"), "{refused}");
    let link_refused = read(&dir.join("away"), 1024).unwrap_err();
    assert!(
        link_refused.ends_with("is not a regular file"),
        "{link_refused}"
    );
    std::fs::remove_dir_all(&dir).unwrap();
}
