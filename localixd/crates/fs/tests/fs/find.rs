//! A session's file found by its id under its harness's folder: by name at any depth the bounds
//! allow, the newest of several, nothing for an id no file holds.

use std::time::{Duration, SystemTime};

use localixd_fs::session::{FIND_DEPTH, find};

use super::Folder;

fn write(root: &Folder, name: &str) -> std::path::PathBuf {
    let path = root.at(name);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(&path, b"{}\n").unwrap();
    path
}

#[test]
fn a_file_is_found_by_the_id_its_name_holds_however_deep() {
    let root = Folder::new();
    write(&root, "other/one.jsonl");
    let path = write(&root, "2026/12/20/rollout-2026-12-20T03-12-00-s-42.jsonl");
    assert_eq!(find(&root.at(""), "s-42").unwrap(), Some(path));
    assert_eq!(find(&root.at(""), "s-43").unwrap(), None);
    assert_eq!(find(&root.at(""), "").unwrap(), None);
}

#[test]
fn of_two_files_with_the_id_the_newest_is_found() {
    let root = Folder::new();
    let old = write(&root, "a/s-7.jsonl");
    let new = write(&root, "b/s-7.jsonl");
    let file = std::fs::File::options().write(true).open(&old).unwrap();
    file.set_modified(SystemTime::now() - Duration::from_secs(60))
        .unwrap();
    assert_eq!(find(&root.at(""), "s-7").unwrap(), Some(new));
}

#[test]
fn a_file_below_the_depth_bound_is_not_found() {
    let root = Folder::new();
    let deep = (0..=FIND_DEPTH)
        .map(|n| format!("d{n}"))
        .collect::<Vec<_>>()
        .join("/");
    write(&root, &format!("{deep}/s-9.jsonl"));
    assert_eq!(find(&root.at(""), "s-9").unwrap(), None);
}

#[test]
fn a_root_that_is_not_there_is_an_error() {
    let root = Folder::new();
    assert!(find(&root.at("none"), "s-1").is_err());
}
