//! Tests of `read`: a snapshot put together from what localixd says, a folder that is no
//! repository or a machine with no git told as such, and what git ignores handed to the watch.

use super::super::log::Commit;
use super::super::port::fake::Fake;
use super::super::port::{Daemon, File, Mark, Refusal, Status, Why};
use super::super::state::{Branch, Counts, Repo};
use super::snapshot;
use std::path::Path;

/// A stand-in that refuses everything so.
struct Refusing(Why);

impl Refusing {
    fn refusal(&self) -> Refusal {
        Refusal::new(self.0, "refused")
    }
}

impl Daemon for Refusing {
    fn status(&self, _: &Path, _: bool) -> Result<Status, Refusal> {
        Err(self.refusal())
    }
    fn branches(&self, _: &Path) -> Result<Vec<Branch>, Refusal> {
        Err(self.refusal())
    }
    fn log(&self, _: &Path, _: usize) -> Result<Vec<Commit>, Refusal> {
        Err(self.refusal())
    }
    fn diff(&self, _: &Path, _: &str, _: bool, _: Option<&str>) -> Result<(String, bool), Refusal> {
        Err(self.refusal())
    }
    fn change(&self, _: &Path, _: &super::super::port::Doing) -> Result<(), Refusal> {
        Err(self.refusal())
    }
    fn patch(&self, _: &Path, _: bool) -> Result<super::super::port::Patch, Refusal> {
        Err(self.refusal())
    }
    fn show(&self, _: &Path, _: &str) -> Result<(String, bool), Refusal> {
        Err(self.refusal())
    }
    fn repositories(&self, _: &Path) -> Result<Vec<String>, Refusal> {
        Err(self.refusal())
    }
    fn watch(
        &self,
        _: &Path,
        _: super::super::port::Heard,
    ) -> Result<super::super::port::Watching, String> {
        Err("refused".into())
    }
}

#[test]
fn a_status_its_branches_and_its_commits_are_one_snapshot() {
    let root = Path::new("/w/shop");
    let fake = Fake::new();
    fake.set(
        root,
        Status {
            branch: Some("main".into()),
            head: Some("abcdef0123".into()),
            upstream: Some("origin/main".into()),
            ahead: 1,
            files: vec![File {
                path: "src/a.rs".into(),
                from: None,
                index: Mark::Modified,
                worktree: Mark::Modified,
                staged: Some(Counts {
                    added: Some(2),
                    removed: Some(1),
                }),
                changed: Some(Counts {
                    added: Some(3),
                    removed: Some(0),
                }),
            }],
            remote: Some("origin".into()),
            default_branch: Some("main".into()),
            ignored: vec!["target/".into()],
            ..Status::default()
        },
    );
    *crate::lock(&fake.branches) = vec![Branch {
        name: "main".into(),
        current: true,
    }];
    *crate::lock(&fake.commits) = vec![Commit {
        sha: "abcdef0123".into(),
        subject: "Fix the parser".into(),
        when: 1,
    }];
    let (snap, ignored) = snapshot(&*fake, root, |_| "rust", 7);
    assert_eq!(ignored, ["target/"]);
    let state = &snap.state;
    assert_eq!((state.repo, state.seq), (Repo::Ok, 7));
    assert_eq!(state.head.head.as_deref(), Some("abcdef0"));
    assert_eq!(state.groups.staged[0].added, Some(2));
    assert_eq!(state.groups.changes[0].added, Some(3));
    assert_eq!(state.groups.changes[0].picture, "rust");
    let last = state.last_commit.as_ref().unwrap();
    // One commit ahead of its upstream: the last one is not pushed yet.
    assert_eq!(
        (last.summary.as_str(), last.pushed),
        ("Fix the parser", false)
    );
    assert!(state.remote);
    assert_eq!(snap.default_branch.as_deref(), Some("main"));
}

#[test]
fn no_repository_and_no_git_are_told_as_such_and_any_other_refusal_as_an_error() {
    let root = Path::new("/w/shop");
    let read = |why| snapshot(&Refusing(why), root, |_| "file", 1).0;
    assert_eq!(read(Why::NotARepository).state.repo, Repo::None);
    assert_eq!(read(Why::NoGit).state.repo, Repo::NoGit);
    let unreached = read(Why::Unreached);
    assert!(unreached.state.error.is_some());
}
