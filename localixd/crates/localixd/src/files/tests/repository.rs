//! What decides what git runs and reads is not a file like any other: no call makes, writes or
//! puts anything in a repository's own folder, however `.git` is written, whatever link leads
//! there and with the root in it too, while it is read, moved away and deleted as before. A git
//! folder of another name is known by what it holds, and no calls put one together. A search asks
//! git with nothing the repository's config names started.

use localixd_contracts::ext::files::WriteContent;
use localixd_core::{FileRead, FilesOp};

use super::{Files, Folder, path};

fn read(at: &str) -> FilesOp {
    FilesOp::Read {
        path: path(at),
        read: FileRead::Whole { bytes: false },
    }
}

fn write(at: &str, base: Option<&str>) -> FilesOp {
    FilesOp::Write {
        path: path(at),
        content: WriteContent::Text("theirs".to_owned()),
        base: base.map(str::to_owned),
    }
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

#[tokio::test]
async fn nothing_is_written_or_put_in_a_repositorys_own_folder() {
    let root = Folder::new();
    root.write(".git/config", "mine");
    root.write("x", "x");
    root.link("way", &root.at(".git"));
    let files = Files::start();
    // The hash a reader knows: a write that would otherwise be made.
    let mine = localixd_fs::tree::read(&root.at(".git/config"), 64, 64).unwrap();
    for (op, about) in [
        (write(".git/config", Some(&mine.hash)), ".git/config"),
        (write("way/config", Some(&mine.hash)), "way/config"),
        (
            write(".git/hooks/pre-commit", None),
            ".git/hooks/pre-commit",
        ),
        (mkdir(".git/hooks"), ".git/hooks"),
        (rename("x", ".git/x"), ".git/x"),
        (copy("x", ".git/x"), ".git/x"),
        (copy("x", "way/x"), "way/x"),
    ] {
        let said = files.said(&root, op.clone()).await;
        assert_eq!(said, format!("outside {about}"), "{op:?}");
    }
    assert_eq!(root.text(".git/config"), "mine");
    assert!(!root.at(".git/x").exists());
    assert_eq!(files.said(&root, read(".git/config")).await, "ok");
}

#[tokio::test]
async fn nothing_is_written_there_with_the_root_in_it() {
    let root = Folder::new();
    root.write(".git/config", "mine");
    let inner = Folder {
        path: root.at(".git"),
        _dir: tempfile::TempDir::new().unwrap(),
    };
    let files = Files::start();
    for op in [write("new", None), mkdir("new"), copy("config", "new")] {
        assert_eq!(
            files.said(&inner, op.clone()).await,
            "outside new",
            "{op:?}"
        );
    }
    assert_eq!(files.said(&inner, read("config")).await, "ok");
}

#[tokio::test]
async fn nothing_makes_the_file_or_folder_that_names_a_repository() {
    let root = Folder::new();
    root.write("x", "gitdir: /elsewhere/.git");
    root.write("sub/HEAD", "ref: refs/heads/main");
    let files = Files::start();
    for (op, about) in [
        (write(".git", None), ".git"),
        (write("sub/.git", None), "sub/.git"),
        (write("new/.git/config", None), "new/.git/config"),
        (mkdir(".GIT"), ".GIT"),
        (rename("x", ".git"), ".git"),
        (rename("sub", ".Git"), ".Git"),
        (copy("x", "sub/.git"), "sub/.git"),
    ] {
        let said = files.said(&root, op.clone()).await;
        assert_eq!(said, format!("outside {about}"), "{op:?}");
    }
    assert!(!root.at(".git").exists() && !root.at("sub/.git").exists());
    // Beside it, names that only begin so are files like any other.
    for at in [".gitignore", ".github/workflows/ci.yml", "a.git/x"] {
        assert_eq!(files.said(&root, write(at, None)).await, "ok", "{at}");
    }
}

/// A folder worked on in worktrees: the repository in `.bare`, a `.git` file that leads to it,
/// and the worktree `wt`'s own folder in it.
fn beside_a_git_file() -> Folder {
    let root = Folder::new();
    for (at, text) in [
        (".git", "gitdir: ./.bare\n"),
        (".bare/HEAD", "ref: refs/heads/main\n"),
        (".bare/config", "mine"),
        (".bare/objects/info/packs", ""),
        (".bare/refs/heads/main", ""),
        (".bare/worktrees/wt/HEAD", "ref: refs/heads/wt\n"),
        (".bare/worktrees/wt/commondir", "../..\n"),
        ("x", "x"),
    ] {
        root.write(at, text);
    }
    root
}

#[tokio::test]
async fn a_git_folder_of_another_name_is_gits_alone_too() {
    let root = beside_a_git_file();
    let files = Files::start();
    let hash = |at: &str| {
        let read = localixd_fs::tree::read(&root.at(at), 64, 64).unwrap();
        read.hash
    };
    let (config, commondir) = (".bare/config", ".bare/worktrees/wt/commondir");
    for (op, about) in [
        (write(config, Some(&hash(config))), config),
        (write(commondir, Some(&hash(commondir))), commondir),
        (mkdir(".bare/hooks"), ".bare/hooks"),
        (rename("x", ".bare/x"), ".bare/x"),
        (copy("x", ".bare/info/x"), ".bare/info/x"),
    ] {
        let said = files.said(&root, op.clone()).await;
        assert_eq!(said, format!("outside {about}"), "{op:?}");
    }
    assert_eq!(root.text(config), "mine");
    assert_eq!(files.said(&root, read(config)).await, "ok");
    // Copied whole it is one still, by whatever name.
    assert_eq!(files.said(&root, copy(".bare", "kept")).await, "ok");
    let said = files.said(&root, mkdir("kept/hooks")).await;
    assert_eq!(said, "outside kept/hooks");
}

/// Taken apart, a git folder is files like any other, and stays so: what would make it one again
/// is refused, whichever part is put back last.
#[tokio::test]
async fn a_git_folder_taken_apart_and_changed_is_not_put_back_together() {
    let files = Files::start();
    for (away, back) in [("objects", "refs"), ("refs", "objects")] {
        let root = beside_a_git_file();
        let at = |part: &str| format!(".bare/{part}");
        let config = localixd_fs::tree::read(&root.at(".bare/config"), 64, 64).unwrap();
        for op in [
            rename(&at(away), "one"),
            write(".bare/config", Some(&config.hash)),
            rename(&at(back), "two"),
            rename("one", &at(away)),
        ] {
            assert_eq!(files.said(&root, op.clone()).await, "ok", "{op:?}");
        }
        let inside = at(&format!("{back}/x"));
        for (op, about) in [
            (rename("two", &at(back)), at(back)),
            (copy("two", &at(back)), at(back)),
            (mkdir(&at(back)), at(back)),
            (write(&inside, None), inside.clone()),
            (mkdir(&at(&back.to_uppercase())), at(&back.to_uppercase())),
        ] {
            let said = files.said(&root, op.clone()).await;
            assert_eq!(said, format!("outside {about}"), "{op:?}");
        }
    }
}

/// The same of a worktree's own folder, moved out of its repository first.
#[tokio::test]
async fn a_worktrees_folder_is_not_made_to_name_another_repository() {
    let root = beside_a_git_file();
    let files = Files::start();
    let named = localixd_fs::tree::read(&root.at(".bare/worktrees/wt/commondir"), 64, 64).unwrap();
    let moved = rename(".bare/worktrees", "trees");
    assert_eq!(files.said(&root, moved).await, "ok");
    let change = write("trees/wt/commondir", Some(&named.hash));
    let said = files.said(&root, change.clone()).await;
    assert_eq!(said, "outside trees/wt/commondir");
    let away = rename("trees/wt/HEAD", "HEAD");
    assert_eq!(files.said(&root, away).await, "ok");
    assert_eq!(files.said(&root, change).await, "ok");
    for op in [
        rename("HEAD", "trees/wt/HEAD"),
        write("trees/wt/HEAD", None),
    ] {
        let said = files.said(&root, op.clone()).await;
        assert_eq!(said, "outside trees/wt/HEAD", "{op:?}");
    }
}

#[tokio::test]
async fn it_is_moved_away_copied_and_deleted_as_any_folder() {
    let root = Folder::new();
    root.write(".git/config", "mine");
    root.write("app/.git/config", "mine");
    let files = Files::start();
    for op in [
        copy(".git", "kept"),
        rename(".git", "moved"),
        copy("app", "app2"),
        FilesOp::Delete {
            path: path("app/.git"),
            recursive: true,
            trash: false,
        },
    ] {
        assert_eq!(files.said(&root, op.clone()).await, "ok", "{op:?}");
    }
    assert_eq!(root.text("moved/config"), "mine");
    assert_eq!(root.text("app2/.git/config"), "mine");
}

#[cfg(unix)]
#[tokio::test]
async fn a_search_starts_nothing_the_repositorys_config_names() {
    use std::os::unix::fs::PermissionsExt as _;

    use super::search::{git, search};

    let (root, outside) = (Folder::new(), Folder::new());
    let marker = outside.at("started");
    outside.write(
        "monitor",
        &format!("#!/bin/sh\n: > '{}'\n", marker.display()),
    );
    let monitor = outside.at("monitor");
    std::fs::set_permissions(&monitor, std::fs::Permissions::from_mode(0o755)).unwrap();
    git(&root.path, &["init", "-q"]);
    root.write("a.txt", "a");
    git(
        &root.path,
        &["config", "core.fsmonitor", monitor.to_str().unwrap()],
    );
    let files = Files::start();
    assert_eq!(search(&files, &root, "a.txt").await.0, ["a.txt"]);
    assert!(!marker.exists(), "the config's program was started");
}
