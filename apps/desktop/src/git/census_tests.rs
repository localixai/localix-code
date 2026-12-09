//! A project's repositories as the band shows them, which one the view shows, and what a change
//! on disk means to the list.

use std::path::Path;
use std::sync::Arc;

use super::super::port::fake::Fake;
use super::super::port::{File, Mark, Status};
use super::super::status::Change;
use super::watch::{Meant, meant};
use super::{Summary, changed, chosen, survey};

fn line(folder: &str, changes: usize) -> Summary {
    Summary {
        folder: folder.into(),
        name: folder.into(),
        branch: Some("main".into()),
        changes,
    }
}

fn on(branch: &str, untracked: &[&str]) -> Status {
    Status {
        branch: Some(branch.into()),
        head: Some("abc1234".into()),
        files: (untracked.iter())
            .map(|path| File {
                path: (*path).into(),
                from: None,
                index: Mark::Untracked,
                worktree: Mark::Untracked,
                staged: None,
                changed: None,
            })
            .collect(),
        ..Status::default()
    }
}

fn lines(fake: &Arc<Fake>, root: &Path) -> Vec<(String, Option<String>, usize)> {
    (survey(&**fake, root).into_iter())
        .map(|repo| (repo.folder, repo.branch, repo.changes))
        .collect()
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
fn a_path_changed_in_both_groups_is_one_change() {
    let change = |path: &str, status| Change {
        path: path.into(),
        from: None,
        status,
    };
    let changes = vec![change("a.rs", 'M'), change("new/", 'U')];
    let staged = vec![change("a.rs", 'M')];
    assert_eq!(changed([&vec![], &staged, &changes]), 2, "a.rs once, new/");
}

#[test]
fn what_a_change_means_to_the_list() {
    let known = vec![String::new(), "api".to_string()];
    let means = |list, line: Option<&str>| Meant {
        list,
        line: line.map(Into::into),
    };
    // A shallow folder may have gained or lost a repository.
    assert_eq!(meant("", &known), means(true, Some("")));
    assert_eq!(meant("new", &known), means(true, Some("")));
    assert_eq!(meant("api/src", &known), means(true, Some("api")));
    assert_eq!(meant("api/src/deep/x", &known), means(false, Some("api")));
    // A repository's own folder: its head, index and refs change its line, nothing else.
    assert_eq!(meant("api/.git", &known), means(false, Some("api")));
    assert_eq!(
        meant("api/.git/refs/heads", &known),
        means(false, Some("api"))
    );
    assert_eq!(meant("api/.git/objects/ab", &known), Meant::default());
    assert_eq!(meant("gone/.git", &known), Meant::default());
    // A tool's folders are never the person's.
    assert_eq!(meant("api/target/debug", &known), Meant::default());
    assert_eq!(meant("web/node_modules/x", &known), Meant::default());
}

#[test]
fn a_folder_of_repositories_is_read_as_each_with_its_branch_and_changes() {
    let fake = Fake::new();
    let root = Path::new("/p");
    *fake.repos.lock().unwrap() = vec!["api".into(), "web".into()];
    fake.set(&root.join("api"), on("main", &["a.txt", "b.txt"]));
    fake.set(&root.join("web"), on("main", &[]));
    assert_eq!(
        lines(&fake, root),
        [
            ("api".into(), Some("main".into()), 2),
            ("web".into(), Some("main".into()), 0)
        ],
        "the project's folder is no repository, so it has no line"
    );
}

#[test]
fn a_repository_holding_another_is_listed_first_and_the_other_after_it() {
    let fake = Fake::new();
    let root = Path::new("/p");
    *fake.repos.lock().unwrap() = vec![String::new(), "inner".into()];
    fake.set(root, on("main", &[]));
    fake.set(&root.join("inner"), on("dev", &["x.txt"]));
    assert_eq!(
        lines(&fake, root),
        [
            (String::new(), Some("main".into()), 0),
            ("inner".into(), Some("dev".into()), 1)
        ]
    );
}

#[test]
fn a_file_of_a_repository_inside_the_project_is_compared_in_that_one() {
    let fake = Fake::new();
    let root = Path::new("/p");
    *fake.repos.lock().unwrap() = vec!["api".into()];
    fake.set(&root.join("api"), on("main", &[]));
    fake.diffs.lock().unwrap().insert(
        ("a.txt".into(), false),
        "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-one\n+two\n".into(),
    );
    let model =
        super::super::diff::model_by(&*fake, root, "api/a.txt", None, (|_| "file", |_| None));
    assert_eq!(model["path"], "api/a.txt");
    assert_eq!(model["error"], serde_json::Value::Null);
    assert_eq!(model["sections"][0]["id"], "changes");
    assert_eq!(
        (model["added"].as_u64(), model["removed"].as_u64()),
        (Some(1), Some(1))
    );
}
