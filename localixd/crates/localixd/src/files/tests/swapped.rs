//! A folder replaced by a link once a path through it was checked: each call reaches the checked
//! path with no link followed, or fails, and nothing out of the root is read or changed. Each case
//! checks the path as a call does, puts the link in, then does the call's work on what was checked.

use std::path::PathBuf;

use localixd_fs::{entries, tree, write};

use localixd_contracts::ext::files::WriteContent;
use localixd_core::{FileRead, FilesOp};

use super::{Files, Folder, path};
use crate::files::place::Place;

/// A root with `a/f` in it, and a folder outside it with an `f` and an `inner/f` of its own.
struct Swap {
    root: Folder,
    outside: Folder,
}

impl Swap {
    fn new() -> Self {
        let (root, outside) = (Folder::new(), Folder::new());
        root.write("a/f", "mine");
        root.write("a/inner/f", "mine");
        outside.write("f", "theirs");
        outside.write("inner/f", "theirs");
        Self { root, outside }
    }

    /// Where `path` was checked to be, and `a` a link out of the root by the time it is used.
    fn checked(&self, path: &str) -> PathBuf {
        let place = Place::new(self.root.path.clone(), None);
        let checked = place.resolve(path).unwrap().real;
        self.swap();
        checked
    }

    /// The same for an entry named in its folder.
    fn entry(&self, path: &str) -> PathBuf {
        let place = Place::new(self.root.path.clone(), None);
        let checked = place.entry(path).unwrap().real;
        self.swap();
        checked
    }

    fn swap(&self) {
        if self.root.at("b").exists() {
            return;
        }
        std::fs::rename(self.root.at("a"), self.root.at("b")).unwrap();
        self.root.link("a", &self.outside.path);
    }

    /// What is outside is as it was, and nothing was added to it.
    fn untouched(&self) {
        assert_eq!(self.outside.text("f"), "theirs");
        assert_eq!(self.outside.text("inner/f"), "theirs");
        let names = std::fs::read_dir(&self.outside.path).unwrap().count();
        assert_eq!(names, 2, "only f and inner");
    }
}

#[test]
fn a_read_and_a_list_do_not_follow_it() {
    let swap = Swap::new();
    let read = tree::read(&swap.checked("a/f"), 64, 64);
    assert!(read.is_err(), "{read:?}");
    let swap = Swap::new();
    let slice = tree::read_slice(&swap.checked("a/f"), 0, 64);
    assert!(slice.is_err(), "{slice:?}");
    for folder in ["a", "a/inner"] {
        let swap = Swap::new();
        let listed = tree::list(&swap.checked(folder), 10);
        assert!(listed.is_err(), "{folder}: {listed:?}");
    }
}

#[test]
fn a_write_and_a_new_folder_do_not_follow_it() {
    let swap = Swap::new();
    let theirs = tree::read(&swap.outside.at("f"), 64, 64).unwrap().hash;
    let replaced = write::replace(&swap.checked("a/f"), b"changed", Some(&theirs));
    assert!(replaced.is_err(), "{replaced:?}");
    swap.untouched();
    for new in ["a/new", "a/new/deep"] {
        let swap = Swap::new();
        let made = write::replace(&swap.checked(new), b"new", None);
        assert!(made.is_err(), "{new}: {made:?}");
        swap.untouched();
        let swap = Swap::new();
        let made = entries::make_folder(&swap.checked(new));
        assert!(made.is_err(), "{new}: {made:?}");
        swap.untouched();
    }
}

#[test]
fn a_move_a_copy_and_a_delete_do_not_follow_it() {
    for entry in ["a/f", "a/inner"] {
        let swap = Swap::new();
        let moved = entries::move_entry(&swap.entry(entry), &swap.root.at("got"));
        assert!(moved.is_err(), "{entry}: {moved:?}");
        swap.untouched();
        let copied =
            entries::copy_entry(&swap.root.path, &swap.root.at(entry), &swap.root.at("got"));
        assert!(copied.is_err(), "{entry}: {copied:?}");
        assert!(!swap.root.at("got").exists());
        let removed = entries::remove_entry(&swap.root.at(entry), true);
        assert!(removed.is_err(), "{entry}: {removed:?}");
        swap.untouched();
        swap.root.write("mine", "mine");
        let into = swap.root.at("a/new");
        let moved = entries::move_entry(&swap.root.at("mine"), &into);
        assert!(moved.is_err(), "{moved:?}");
        let copied = entries::copy_entry(&swap.root.path, &swap.root.at("mine"), &into);
        assert!(copied.is_err(), "{copied:?}");
        swap.untouched();
    }
}

/// A link that stays inside the root is worked through as ever, each refusal naming the path as
/// the call did; a link in a file's own place is no file.
#[tokio::test]
async fn a_link_that_stays_inside_is_worked_through() {
    let root = Folder::new();
    root.write("a/f", "mine");
    root.link("in", &root.at("a"));
    root.link("to-f", &root.at("a/f"));
    let files = Files::start();
    let read = |at: &str| FilesOp::Read {
        path: path(at),
        read: FileRead::Whole { bytes: false },
    };
    let write = |at: &str, base: Option<String>| FilesOp::Write {
        path: path(at),
        content: WriteContent::Text("changed".to_owned()),
        base,
    };
    let rename = |from: &str, to: &str| FilesOp::Rename {
        from: path(from),
        to: path(to),
    };
    let hash = tree::read(&root.at("a/f"), 64, 64).unwrap().hash;
    for (op, said) in [
        (read("in/f"), "ok"),
        (FilesOp::List { path: path("in") }, "ok"),
        (write("in/f", Some(hash.clone())), "ok"),
        (write("in/f", Some(hash)), "conflict in/f"),
        (write("in/new/f", None), "ok"),
        (read("in/gone"), "missing in/gone"),
        (read("in"), "not-a-file in"),
        (read("to-f"), "not-a-file to-f"),
        (write("to-f", None), "not-a-file to-f"),
        (rename("in/gone", "in/g"), "missing in/gone"),
        (rename("in/f", "in/none/f"), "missing in/none"),
        (rename("in/f", "in/new"), "exists in/new"),
        (rename("in/f", "in/g"), "ok"),
    ] {
        assert_eq!(files.said(&root, op.clone()).await, said, "{op:?}");
    }
    assert_eq!(root.text("a/g"), "changed");
    assert_eq!(root.text("a/new/f"), "changed");
}
