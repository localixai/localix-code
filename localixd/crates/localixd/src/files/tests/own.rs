//! The daemon's own folder under a root above it: no call reads, writes, lists, moves, copies or
//! deletes it or anything in it, however its name is written or whatever link leads there, nor
//! moves, copies or deletes a folder that holds it; what is beside it is a file like any other.

use localixd_core::{FileRead, FilesDone, FilesOp};

use super::{Files, Folder, path};

/// A person's home with the daemon's folder in it, one level down, and that daemon's files.
fn home() -> (Folder, Files) {
    let root = Folder::new();
    root.write("me/.localixd/access.toml", "mine");
    root.write("me/notes.txt", "notes");
    let files = Files::owning(&root.at("me/.localixd"));
    (root, files)
}

fn read(at: &str) -> FilesOp {
    FilesOp::Read {
        path: path(at),
        read: FileRead::Whole { bytes: false },
    }
}

fn write(at: &str, base: Option<&str>) -> FilesOp {
    FilesOp::Write {
        path: path(at),
        content: localixd_contracts::ext::files::WriteContent::Text("theirs".to_owned()),
        base: base.map(str::to_owned),
    }
}

fn list(at: &str) -> FilesOp {
    FilesOp::List { path: path(at) }
}

fn mkdir(at: &str) -> FilesOp {
    FilesOp::Mkdir { path: path(at) }
}

fn rename(from: &str, to: &str) -> FilesOp {
    FilesOp::Rename {
        from: path(from),
        to: path(to),
    }
}

fn copy(from: &str, to: &str) -> FilesOp {
    FilesOp::Copy {
        from: path(from),
        to: path(to),
    }
}

fn delete(at: &str, trash: bool) -> FilesOp {
    FilesOp::Delete {
        path: path(at),
        recursive: true,
        trash,
    }
}

#[tokio::test]
async fn no_call_reaches_the_daemons_own_folder_from_a_root_above_it() {
    let (root, files) = home();
    // The hash a reader outside the daemon knows: a write that would otherwise be made.
    let mine = localixd_fs::tree::read(&root.at("me/.localixd/access.toml"), 64, 64).unwrap();
    let refused = [
        (read("me/.localixd/access.toml"), "me/.localixd/access.toml"),
        (
            write("me/.localixd/access.toml", Some(&mine.hash)),
            "me/.localixd/access.toml",
        ),
        (write("me/.localixd/new", None), "me/.localixd/new"),
        (list("me/.localixd"), "me/.localixd"),
        (mkdir("me/.localixd/a/b"), "me/.localixd/a/b"),
        (
            rename("me/.localixd/access.toml", "me/a.toml"),
            "me/.localixd",
        ),
        (
            rename("me/notes.txt", "me/.localixd/notes.txt"),
            "me/.localixd",
        ),
        (copy("me/.localixd", "me/copied"), "me/.localixd"),
        (rename("me/.localixd", "me/moved"), "me/.localixd"),
        (delete("me/.localixd", false), "me/.localixd"),
    ];
    for (op, about) in refused {
        let said = files.said(&root, op.clone()).await;
        assert_eq!(said, format!("outside {about}"), "{op:?}");
    }
    assert_eq!(root.text("me/.localixd/access.toml"), "mine");
    assert!(!root.at("me/.localixd/new").exists());
    assert_eq!(files.said(&root, read("me/notes.txt")).await, "ok");
}

#[tokio::test]
async fn a_folder_that_holds_it_is_not_moved_copied_or_deleted() {
    let (root, files) = home();
    for op in [
        rename("me", "you"),
        copy("me", "you"),
        delete("me", false),
        delete("me", true),
    ] {
        assert_eq!(files.said(&root, op.clone()).await, "outside me", "{op:?}");
    }
    assert_eq!(root.text("me/.localixd/access.toml"), "mine");
    assert!(!root.at("you").exists());
    // Beside it everything is as in any root, its name in the listing included.
    assert_eq!(
        files
            .said(&root, rename("me/notes.txt", "me/kept.txt"))
            .await,
        "ok"
    );
    let Ok(FilesDone::Listed(listed)) = files.call(&root, list("me")).await else {
        panic!("not a listing");
    };
    let names: Vec<&str> = listed.entries.iter().map(|e| e.name.as_str()).collect();
    assert_eq!(names, vec![".localixd", "kept.txt"]);
}

#[tokio::test]
async fn a_link_into_it_is_not_followed_and_is_itself_an_entry_like_any_other() {
    let (root, files) = home();
    root.link("way", &root.at("me/.localixd"));
    assert_eq!(
        files.said(&root, read("way/access.toml")).await,
        "outside way/access.toml"
    );
    assert_eq!(files.said(&root, list("way")).await, "outside way");
    assert_eq!(files.said(&root, delete("way", false)).await, "ok");
    assert_eq!(root.text("me/.localixd/access.toml"), "mine");
}

/// Where the disk ignores case, another case of its name is the same folder.
#[tokio::test]
async fn another_case_of_its_name_is_the_same_folder() {
    let (root, files) = home();
    if !root.at("ME").exists() {
        return;
    }
    let read = files.said(&root, read("ME/.LOCALIXD/access.toml")).await;
    assert_eq!(read, "outside ME/.LOCALIXD/access.toml");
    for op in [
        rename("me/.LOCALIXD", "me/moved"),
        copy("me/.LOCALIXD", "me/moved"),
        delete("me/.LOCALIXD", false),
    ] {
        let said = files.said(&root, op).await;
        assert_eq!(said, "outside me/.LOCALIXD");
    }
    assert_eq!(files.said(&root, copy("ME", "you")).await, "outside ME");
    assert_eq!(root.text("me/.localixd/access.toml"), "mine");
}

/// A daemon's folder kept elsewhere, `.localixd` a link to it through another link: the daemon goes
/// by that name at its next read, so nothing takes the place of a link on the way to its folder.
#[tokio::test]
async fn a_link_the_daemon_goes_by_to_its_folder_is_not_moved_deleted_or_made_anew() {
    let root = Folder::new();
    root.write("kept/state/access.toml", "mine");
    root.write("me/theirs/access.toml", "theirs");
    root.link("me/dots", &root.at("kept"));
    root.link("me/.localixd", std::path::Path::new("dots/state"));
    let files = Files::owning(&root.at("me/.localixd"));
    for (op, about) in [
        (rename("me/.localixd", "me/moved"), "me/.localixd"),
        (delete("me/.localixd", false), "me/.localixd"),
        (delete("me/.localixd", true), "me/.localixd"),
        (delete("me/.LOCALIXD", false), "me/.LOCALIXD"),
        (rename("me/dots", "me/moved"), "me/dots"),
        (delete("me/dots", false), "me/dots"),
        (rename("me", "you"), "me"),
        (delete("me", false), "me"),
        (rename("kept", "moved"), "kept"),
    ] {
        let said = files.said(&root, op.clone()).await;
        assert_eq!(said, format!("outside {about}"), "{op:?}");
    }
    // The link gone by another hand: no call makes a folder of the daemon's in its place.
    std::fs::remove_file(root.at("me/.localixd")).unwrap();
    for (op, about) in [
        (mkdir("me/.localixd"), "me/.localixd"),
        (
            write("me/.localixd/access.toml", None),
            "me/.localixd/access.toml",
        ),
        (rename("me/theirs", "me/.localixd"), "me/.localixd"),
        (copy("me/theirs", "me/.localixd"), "me/.localixd"),
    ] {
        let said = files.said(&root, op.clone()).await;
        assert_eq!(said, format!("outside {about}"), "{op:?}");
    }
    assert!(!root.at("me/.localixd").exists());
    assert_eq!(root.text("kept/state/access.toml"), "mine");
    assert_eq!(files.said(&root, read("me/theirs/access.toml")).await, "ok");
}
