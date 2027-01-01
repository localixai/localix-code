//! The folder when an install does not come to its end, and when what was installed is not what is there any more.

use serde_json::json;

use super::*;

/// What speaks here, in three files.
const NAMES: [&str; 3] = ["one.onnx", "three.json", "two.onnx"];

fn list() -> Manifest {
    let file = |name: &&str| {
        let sha256 = "a".repeat(64);
        json!({ "file": name, "url": "https://a.example/x", "size": 1, "sha256": sha256 })
    };
    let speech: Vec<_> = NAMES.iter().map(file).collect();
    let list = json!({ "packs": [], "shared": [], "speech": speech });
    Manifest::parse(&list.to_string()).unwrap()
}

fn folder(root: &Path) -> Folder {
    Folder::open(root.to_owned(), list(), Lines::new(|_| {}))
}

/// The names there are in `root`, in order.
fn names(root: &Path) -> Vec<String> {
    let entries = std::fs::read_dir(root).unwrap().flatten();
    let names = entries.map(|entry| entry.file_name().to_string_lossy().into_owned());
    let mut names: Vec<String> = names.collect();
    names.sort();
    names
}

/// A folder in `root` with all of them as they were brought.
fn brought(root: &Path) -> PathBuf {
    let from = root.join(".coming-1");
    std::fs::create_dir(&from).unwrap();
    for name in NAMES {
        std::fs::write(from.join(name), name).unwrap();
    }
    from
}

fn is_here(folder: &Folder) -> bool {
    folder.plan(&VoiceItem::Speech).unwrap().0.is_empty()
}

#[test]
fn an_install_whose_last_file_has_no_place_leaves_none_of_the_others() {
    let root = tempfile::tempdir().unwrap();
    let root = root.path();
    let mut folder = folder(root);
    let from = brought(root);
    let plan = folder.plan(&VoiceItem::Speech).unwrap();
    // No file takes its place.
    std::fs::create_dir_all(root.join("two.onnx/full")).unwrap();
    assert!(folder.put(&plan, &from).is_err());
    assert_eq!(names(root), [".coming-1", "two.onnx"]);
    assert!(!is_here(&folder));
    // And where it is not kept that they are here, they are not.
    std::fs::remove_dir_all(root.join("two.onnx")).unwrap();
    std::fs::remove_dir_all(&from).unwrap();
    let from = brought(root);
    std::fs::create_dir_all(root.join("kept.json/full")).unwrap();
    assert!(folder.put(&plan, &from).is_err());
    assert_eq!(names(root), [".coming-1", "kept.json"]);
    assert!(!is_here(&folder));
}

#[test]
fn what_a_daemon_that_ended_in_an_install_left_is_swept_by_the_next() {
    for moved in 0..=NAMES.len() {
        let root = tempfile::tempdir().unwrap();
        let root = root.path();
        let from = brought(root);
        for name in &NAMES[..moved] {
            std::fs::rename(from.join(name), root.join(name)).unwrap();
        }
        // No file of its.
        std::fs::write(root.join("note.txt"), "a person's").unwrap();
        let mut next = folder(root);
        next.sweep();
        assert_eq!(names(root), ["note.txt"], "{moved}");
        // What is whole stays.
        let from = brought(root);
        let plan = next.plan(&VoiceItem::Speech).unwrap();
        next.put(&plan, &from).unwrap();
        let mut next = folder(root);
        next.sweep();
        assert!(is_here(&next), "{moved}");
    }
}

/// What cannot be read now may be read at the next start: hundreds of megabytes are not thrown away for it.
#[test]
fn nothing_is_swept_where_it_is_not_known_what_is_kept() {
    let root = tempfile::tempdir().unwrap();
    let root = root.path();
    std::fs::write(root.join("one.onnx"), "whole").unwrap();
    std::fs::create_dir(root.join("kept.json")).unwrap();
    folder(root).sweep();
    assert_eq!(names(root), ["kept.json", "one.onnx"]);
}
