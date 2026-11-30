//! A project's repositories as the band shows them, which one the view shows, and what a change
//! on disk means to the list.

use std::path::Path;

use super::super::op::Limit;
use super::super::run::Git;
use super::super::status::Change;
use super::watch::{Meant, meant};
use super::{Summary, changed, chosen, not_repos, survey};
use crate::testing::Scratch;

fn line(folder: &str, changes: usize) -> Summary {
    Summary {
        folder: folder.into(),
        name: folder.into(),
        branch: Some("main".into()),
        changes,
    }
}

fn git(dir: &Path, args: &[&str]) {
    let ran = Git::find(dir)
        .unwrap()
        .write(args, Limit::Local, &[])
        .unwrap();
    assert!(ran.ok, "git {args:?}: {}", ran.err);
}

#[test]
fn the_view_shows_the_pick_else_the_terminals_repository_else_one_with_changes() {
    let repos = [
        line("", 0),
        line("api", 0),
        line("web", 2),
        line("api/lib", 0),
    ];
    assert_eq!(
        chosen(&repos, Some("api"), Some("web")).as_deref(),
        Some("api")
    );
    assert_eq!(
        chosen(&repos, Some("gone"), None).as_deref(),
        Some("web"),
        "a pick gone"
    );
    assert_eq!(
        chosen(&repos, None, Some("api/lib/src")).as_deref(),
        Some("api/lib")
    );
    assert_eq!(
        chosen(&repos, None, Some("api/src")).as_deref(),
        Some("api")
    );
    assert_eq!(
        chosen(&repos, None, Some("docs")).as_deref(),
        Some(""),
        "the root's"
    );
    let quiet = [line("a", 0), line("b", 0)];
    assert_eq!(
        chosen(&quiet, None, Some("elsewhere")).as_deref(),
        Some("a")
    );
    assert_eq!(chosen(&[], None, None), None);
}

#[test]
fn a_path_changed_in_both_groups_is_one_change_and_a_nested_repository_none() {
    let scratch = Scratch::new();
    std::fs::create_dir_all(scratch.path().join("api/.git")).unwrap();
    let change = |path: &str, status| Change {
        path: path.into(),
        from: None,
        status,
    };
    let mut changes = vec![
        change("a.rs", 'M'),
        change("api/", 'U'),
        change("new/", 'U'),
    ];
    not_repos(scratch.path(), &mut changes);
    let staged = vec![change("a.rs", 'M')];
    assert_eq!(changed([&vec![], &staged, &changes]), 2, "a.rs once, new/");
}

#[test]
fn what_a_change_means_to_the_list() {
    let scratch = Scratch::new();
    let root = scratch.path();
    std::fs::create_dir_all(root.join("api/.git")).unwrap();
    std::fs::create_dir_all(root.join("new/.git")).unwrap();
    let known = vec![String::new(), "api".to_string()];
    assert_eq!(
        meant(root, "new/.git", &known),
        Meant::All,
        "a repository came"
    );
    assert_eq!(
        meant(root, "gone/.git", &[String::from("gone")]),
        Meant::All
    );
    assert_eq!(
        meant(root, "api/.git/index", &known),
        Meant::One("api".into())
    );
    assert_eq!(
        meant(root, "api/.git/objects/ab/cd", &known),
        Meant::Nothing
    );
    assert_eq!(
        meant(root, "api/src/a.rs", &known),
        Meant::One("api".into())
    );
    assert_eq!(meant(root, "README.md", &known), Meant::One(String::new()));
    assert_eq!(meant(root, "api/target/debug/x", &known), Meant::Nothing);
    assert_eq!(
        meant(root, "web/node_modules/x/.git/HEAD", &known),
        Meant::Nothing
    );
}

#[test]
fn a_folder_of_repositories_is_read_as_each_with_its_branch_and_changes() {
    let scratch = Scratch::new();
    let root = scratch.path();
    for folder in ["api", "web"] {
        std::fs::create_dir_all(root.join(folder)).unwrap();
        git(&root.join(folder), &["init", "-q", "-b", "main"]);
    }
    scratch.file("api/a.txt", "a\n");
    scratch.file("api/b.txt", "b\n");
    scratch.file("notes.txt", "not in a repository\n");
    let read = survey(root);
    let lines: Vec<(&str, Option<&str>, usize)> = (read.iter())
        .map(|repo| (repo.folder.as_str(), repo.branch.as_deref(), repo.changes))
        .collect();
    assert_eq!(lines, [("api", Some("main"), 2), ("web", Some("main"), 0)]);
}

#[test]
fn a_repository_holding_another_counts_it_as_no_change_of_its_own() {
    let scratch = Scratch::new();
    let root = scratch.path();
    git(root, &["init", "-q", "-b", "main"]);
    std::fs::create_dir_all(root.join("inner")).unwrap();
    git(&root.join("inner"), &["init", "-q", "-b", "dev"]);
    scratch.file("inner/x.txt", "x\n");
    let read = survey(root);
    let lines: Vec<(&str, Option<&str>, usize)> = (read.iter())
        .map(|repo| (repo.folder.as_str(), repo.branch.as_deref(), repo.changes))
        .collect();
    assert_eq!(lines, [("", Some("main"), 0), ("inner", Some("dev"), 1)]);
    scratch.file("mine.txt", "the outer one's\n");
    let snap = super::super::read::snapshot(root, |_| "file", 0);
    let paths: Vec<&str> = (snap.groups.changes.iter())
        .map(|change| change.path.as_str())
        .collect();
    assert_eq!(
        paths,
        ["mine.txt"],
        "the inner repository is no untracked folder of it"
    );
}

#[test]
fn a_file_of_a_repository_inside_the_project_is_compared_in_that_one() {
    let scratch = Scratch::new();
    let root = scratch.path();
    std::fs::create_dir_all(root.join("api")).unwrap();
    let api = root.join("api");
    git(&api, &["init", "-q", "-b", "main"]);
    git(&api, &["config", "user.email", "test@example.invalid"]);
    git(&api, &["config", "user.name", "Test"]);
    scratch.file("api/a.txt", "one\n");
    git(&api, &["add", "a.txt"]);
    git(&api, &["commit", "-q", "-m", "first"]);
    scratch.file("api/a.txt", "two\n");
    let model = super::super::model(root, "api/a.txt", None, (|_| "file", |_| None));
    assert_eq!(model["path"], "api/a.txt");
    assert_eq!(model["error"], serde_json::Value::Null);
    assert_eq!(model["sections"][0]["id"], "changes");
    assert_eq!(
        (model["added"].as_u64(), model["removed"].as_u64()),
        (Some(1), Some(1))
    );
}
