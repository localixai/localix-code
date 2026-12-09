//! Tests of the trees in sight, from what the window is told: a tree read whole as it comes
//! into sight, a folder opened or shut, a change localixd tells of read again and told only for
//! what changed, and nothing read or heard of a tree no window shows. The stand-in for localixd
//! tells of a change when the test does (`disk::tell`), so nothing here waits on the system.

use std::sync::Arc;

use super::super::tests::{caller, desk};
use super::*;
use crate::files::ops::Files;
use crate::files::ops::disk::{OnDisk, tell};
use crate::testing::Scratch;

/// A project with a few files, its tree in sight, and the news of it read whole.
pub(in crate::desk) fn seen(scratch: &Scratch) -> (Arc<Desk>, ProjectId, Tree) {
    for file in ["Cargo.toml", "src/main.rs", "src/ui/side.css", "docs/a.md"] {
        scratch.file(file, "");
    }
    let desk = desk();
    let on_disk: Arc<dyn Files> = Arc::new(OnDisk);
    assert!(desk.entries.set(on_disk).is_ok());
    let project = caller(&desk, scratch.path(), None).project.id;
    desk.tree_seen(project, true);
    let whole = desk.tree_news(project).unwrap();
    (desk, project, whole)
}

pub(in crate::desk) fn names(branch: &Branch) -> Vec<&str> {
    branch
        .leaves
        .iter()
        .map(|leaf| leaf.name.as_str())
        .collect()
}

/// The news of `project`'s tree once localixd has told of a change in `dirs` under `root`.
fn told(desk: &Desk, project: ProjectId, root: &Path, dirs: &[&str]) -> Tree {
    tell(root, Some(dirs));
    desk.tree_news(project).expect("the change was told")
}

/// Nothing is news of `project`'s tree once localixd has told of a change in `dirs`.
fn quiet(desk: &Desk, project: ProjectId, root: &Path, dirs: &[&str]) {
    tell(root, Some(dirs));
    assert_eq!(desk.tree_news(project), None);
}

#[test]
fn a_tree_in_sight_is_told_whole_then_nothing_until_something_changes() {
    let scratch = Scratch::new();
    let (desk, project, whole) = seen(&scratch);
    assert_eq!(whole.root, scratch.path().canonicalize().unwrap());
    assert_eq!(whole.open, [""]);
    assert_eq!(whole.dirs.len(), 1);
    assert_eq!(names(&whole.dirs[0]), ["docs", "src", "Cargo.toml"]);
    assert!(whole.dirs[0].leaves[0].dir && !whole.dirs[0].leaves[2].dir);
    assert_eq!(desk.tree_news(project), None, "nothing changed");
}

#[test]
fn a_folder_opened_is_told_alone_kept_open_and_shut_with_what_is_under_it() {
    let scratch = Scratch::new();
    let (desk, project, _) = seen(&scratch);
    desk.tree_folder(project, "src", true);
    let news = desk.tree_news(project).unwrap();
    assert_eq!(news.open, ["", "src"]);
    assert_eq!(news.dirs.len(), 1, "only the folder opened is read");
    assert_eq!(
        (news.dirs[0].path.as_str(), names(&news.dirs[0])),
        ("src", vec!["ui", "main.rs"])
    );
    desk.tree_folder(project, "src/ui", true);
    assert_eq!(desk.tree_news(project).unwrap().open, ["", "src", "src/ui"]);

    // Out of sight and in again (the app started again): the folders are open as they were.
    desk.tree_seen(project, false);
    assert_eq!(
        desk.tree_news(project),
        None,
        "a tree nobody shows is not read"
    );
    desk.tree_seen(project, true);
    let again = desk.tree_news(project).unwrap();
    assert_eq!(again.open, ["", "src", "src/ui"]);
    assert_eq!(again.dirs.len(), 3);

    desk.tree_folder(project, "src", false);
    let news = desk.tree_news(project).unwrap();
    assert_eq!(news.open, [""], "what is under a folder shut is shut too");
    assert!(news.dirs.is_empty(), "nothing is read to shut a folder");
}

#[test]
fn only_a_folder_the_tree_shows_can_be_opened() {
    let scratch = Scratch::new();
    let (desk, project, _) = seen(&scratch);
    for path in [
        "..",
        "src/..",
        "/etc",
        "src/ui",
        "nowhere",
        "Cargo.toml",
        "",
    ] {
        desk.tree_folder(project, path, true);
        let news = desk.tree_news(project);
        assert!(
            news.is_none_or(|news| news.open == [""]),
            "{path} was opened"
        );
    }
}

#[test]
fn a_change_on_disk_is_told_as_it_happens_and_only_for_the_folder_it_is_in() {
    let scratch = Scratch::new();
    let (desk, project, _) = seen(&scratch);
    let root = scratch.path();
    desk.tree_folder(project, "src", true);
    desk.tree_news(project).unwrap();

    scratch.file("src/new.rs", "");
    let news = told(&desk, project, root, &["src"]);
    assert_eq!(news.dirs.len(), 1);
    assert_eq!(
        (news.dirs[0].path.as_str(), names(&news.dirs[0])),
        ("src", vec!["ui", "main.rs", "new.rs"])
    );

    // A file only written to changes nothing the tree draws.
    std::fs::write(root.join("src/new.rs"), "fn main() {}").unwrap();
    quiet(&desk, project, root, &["src"]);
    // A change in a folder that is shut is nobody's news.
    scratch.file("docs/b.md", "");
    quiet(&desk, project, root, &["docs"]);

    std::fs::remove_file(root.join("Cargo.toml")).unwrap();
    let news = told(&desk, project, root, &[""]);
    assert_eq!(
        (news.dirs[0].path.as_str(), names(&news.dirs[0])),
        ("", vec!["docs", "src"])
    );

    // Everything to be read again reads what is open, and tells only what changed.
    scratch.file("docs/c.md", "");
    scratch.file("late.txt", "");
    tell(root, None);
    let news = desk.tree_news(project).expect("the root was read again");
    assert_eq!(
        (news.dirs[0].path.as_str(), names(&news.dirs[0])),
        ("", vec!["docs", "src", "late.txt"])
    );
}

#[test]
fn an_open_folder_that_goes_is_shut_and_does_not_open_again_when_it_comes_back() {
    let scratch = Scratch::new();
    let (desk, project, _) = seen(&scratch);
    let root = scratch.path();
    desk.tree_folder(project, "src", true);
    desk.tree_folder(project, "src/ui", true);
    desk.tree_news(project).unwrap();

    std::fs::remove_dir_all(root.join("src")).unwrap();
    // localixd may tell of the folder's own end before its parent's, or both at once: either
    // way the folder is shut and the root told without it.
    tell(root, Some(&["src/ui", "src"]));
    let news = told(&desk, project, root, &[""]);
    assert_eq!(news.open, [""]);
    let top = (news.dirs.iter())
        .find(|dir| dir.path.is_empty())
        .map(names);
    assert_eq!(top, Some(vec!["docs", "Cargo.toml"]));

    scratch.file("src/ui/side.css", "");
    let back = told(&desk, project, root, &[""]);
    assert_eq!(back.open, [""], "it comes back shut");
    assert_eq!(names(&back.dirs[0]), ["docs", "src", "Cargo.toml"]);
}

#[test]
fn a_tree_out_of_sight_is_not_watched() {
    let scratch = Scratch::new();
    let (desk, project, _) = seen(&scratch);
    desk.tree_seen(project, false);
    scratch.file("late.txt", "");
    quiet(&desk, project, scratch.path(), &[""]);
    assert!(crate::lock(&desk.trees).is_empty());
}

#[test]
fn a_file_shown_in_a_tab_opens_the_folders_above_it_and_is_picked() {
    let scratch = Scratch::new();
    let (desk, project, _) = seen(&scratch);
    desk.tree_reveal(project, "src/ui/side.css");
    let news = desk.tree_news(project).unwrap();
    assert_eq!(news.open, ["", "src", "src/ui"]);
    let read: Vec<&str> = news.dirs.iter().map(|dir| dir.path.as_str()).collect();
    assert_eq!(
        read,
        ["src", "src/ui"],
        "each folder above it is read, in order"
    );
    assert_eq!(news.pick.as_deref(), Some("src/ui/side.css"));

    // Shown again, it is picked and nothing more is read; a folder the person shut stays shut
    // until a file in it is shown.
    desk.tree_reveal(project, "src/ui/side.css");
    let again = desk.tree_news(project).unwrap();
    assert!(again.dirs.is_empty());
    assert_eq!(again.pick.as_deref(), Some("src/ui/side.css"));
    desk.tree_folder(project, "src", false);
    assert_eq!(desk.tree_news(project).unwrap().open, [""]);
    desk.tree_reveal(project, "src/main.rs");
    assert_eq!(desk.tree_news(project).unwrap().open, ["", "src"]);

    // A folder is opened itself too.
    desk.tree_reveal(project, "docs");
    let news = desk.tree_news(project).unwrap();
    assert_eq!(
        (news.open, news.pick.as_deref()),
        (vec!["".into(), "docs".into(), "src".into()], Some("docs"))
    );
}

#[test]
fn only_an_entry_under_the_project_is_brought_out() {
    let scratch = Scratch::new();
    let (desk, project, _) = seen(&scratch);
    for path in [
        "../x/y.rs",
        "src/../docs/a.md",
        "/etc/hosts",
        "nowhere/a.rs",
        "Cargo.toml/a.rs",
        "src//main.rs",
        "",
    ] {
        desk.tree_reveal(project, path);
        assert_eq!(desk.tree_news(project), None, "{path} was brought out");
    }
}
