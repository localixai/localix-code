//! The lines of the files git does not track yet, which no run of git counts: a status asked for
//! counts says them, all added, within bounds that keep a huge untracked tree cheap.

use localixd_contracts::ext::git::GitFile;
use localixd_core::{GitDone, GitOp};

use super::{Repo, sh};

/// The status of `repo`'s files, their lines counted or not.
async fn status(repo: &Repo, counts: bool) -> Vec<GitFile> {
    let ignored = false;
    match repo.call(GitOp::Status { counts, ignored }).await {
        Ok(GitDone::Status(status)) => status.files,
        other => panic!("not a status: {other:?}"),
    }
}

/// The lines each file's change in the work tree adds and removes, by its path.
fn changed(files: &[GitFile]) -> Vec<(&str, Option<(u64, u64)>)> {
    let lines =
        |file: &GitFile| (file.changed).map(|lines| (lines.added.get(), lines.removed.get()));
    let mut all: Vec<_> = (files.iter())
        .map(|file| (file.path.as_str(), lines(file)))
        .collect();
    all.sort_unstable();
    all
}

#[tokio::test]
async fn a_new_file_says_its_lines_beside_an_edited_one() {
    let repo = Repo::new();
    repo.write("edited.txt", "one\ntwo\n");
    repo.write("taken-out.txt", "1\n2\n");
    sh(&repo.path, &["add", "."]);
    sh(&repo.path, &["commit", "-q", "-m", "first"]);
    repo.write("edited.txt", "one\nTWO\nthree\n");
    repo.write("deep/new.txt", "a\nb\nc");
    repo.write("empty.txt", "");
    repo.write("logo.png", "PNG\0\x01\n");
    repo.write("huge.txt", &"line\n".repeat(300_000));
    sh(&repo.path, &["rm", "-q", "--cached", "taken-out.txt"]);
    // A repository of its own under the folder is no file.
    std::fs::create_dir(repo.path.join("inner")).unwrap();
    sh(&repo.path.join("inner"), &["init", "-q"]);
    repo.write("inner/x.txt", "x\n");

    let files = status(&repo, true).await;
    assert_eq!(
        changed(&files),
        [
            ("deep/new.txt", Some((3, 0))),
            ("edited.txt", Some((2, 1))),
            ("empty.txt", Some((0, 0))),
            ("huge.txt", None),
            ("logo.png", None),
            // Out of the index and left on the disk: deleted, and new.
            ("taken-out.txt", None),
            ("taken-out.txt", Some((2, 0))),
        ]
    );
    let uncounted = status(&repo, false).await;
    assert!(uncounted.iter().all(|file| file.changed.is_none()));
}

#[cfg(unix)]
#[tokio::test]
async fn a_link_not_tracked_yet_is_never_followed_for_its_lines() {
    let repo = Repo::new();
    let outside = tempfile::tempdir().unwrap();
    std::fs::write(outside.path().join("secret"), "1\n2\n").unwrap();
    std::os::unix::fs::symlink(outside.path().join("secret"), repo.path.join("link")).unwrap();
    assert_eq!(changed(&status(&repo, true).await), [("link", None)]);
}

#[tokio::test]
async fn of_a_huge_untracked_tree_only_the_first_files_are_read() {
    let repo = Repo::new();
    for number in 0..1000 {
        repo.write(&format!("tree/{number:04}.txt"), "one\n");
    }
    let files = status(&repo, true).await;
    let counted: Vec<_> = (changed(&files).into_iter())
        .filter_map(|(path, lines)| lines.map(|_| path))
        .collect();
    assert_eq!((files.len(), counted.len()), (1000, 200));
    assert_eq!(counted.last(), Some(&"tree/0199.txt"));
}

#[tokio::test]
async fn of_many_large_new_files_only_so_much_is_read() {
    let repo = Repo::new();
    for number in 0..20 {
        repo.write(&format!("{number:02}.txt"), &"x\n".repeat(512 * 1024));
    }
    repo.write("a-note.txt", "one\n");
    let files = status(&repo, true).await;
    let changed = changed(&files);
    let counted = changed.iter().filter(|(_, lines)| lines.is_some()).count();
    // Sixteen of a megabyte each; the note after them still would not fit.
    assert_eq!(counted, 16, "{changed:?}");
}
