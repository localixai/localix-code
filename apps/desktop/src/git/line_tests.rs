//! A repository's state in a line.

use super::super::state::{Head, Operation, Repo, State};

fn state(head: Head, files: usize) -> State {
    State {
        head,
        files,
        ..State::of(Repo::Ok, 1)
    }
}

#[test]
fn a_branch_says_its_name_and_the_files_uncommitted() {
    let head = Head {
        branch: Some("main".into()),
        ..Head::default()
    };
    assert_eq!(
        state(head.clone(), 0).line(),
        "on main, nothing uncommitted"
    );
    assert_eq!(state(head.clone(), 1).line(), "on main, 1 file uncommitted");
    assert_eq!(state(head, 4).line(), "on main, 4 files uncommitted");
}

#[test]
fn an_upstream_and_an_operation_under_way_are_said() {
    let head = Head {
        branch: Some("work".into()),
        ahead: 2,
        behind: 1,
        ..Head::default()
    };
    let mut rebasing = state(head, 3);
    rebasing.operation = Some(Operation::Rebase);
    assert_eq!(
        rebasing.line(),
        "on work, 2 ahead, 1 behind, a rebase under way, 3 files uncommitted"
    );
}

#[test]
fn a_detached_head_says_its_commit_short() {
    let head = Head {
        head: Some("0123456789abcdef".into()),
        detached: true,
        ..Head::default()
    };
    assert_eq!(
        state(head, 0).line(),
        "detached at 0123456, nothing uncommitted"
    );
}

#[test]
fn a_folder_with_no_repository_says_so() {
    assert_eq!(State::of(Repo::None, 1).line(), "not a repository");
    assert_eq!(State::of(Repo::NoGit, 1).line(), "Git is not installed");
}
