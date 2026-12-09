//! Tests of `status`, from the files localixd's status names: each state goes to its group, a
//! file staged in part is in two, a rename keeps where it came from, what git ignores is in
//! none, and each group's lines are counted apart.

use super::super::port::{File, Mark};
use super::super::state::Counts;
use super::{Change, grouped};

fn change(path: &str, from: Option<&str>, status: char) -> Change {
    Change {
        path: path.into(),
        from: from.map(Into::into),
        status,
    }
}

fn file(path: &str, index: Mark, worktree: Mark) -> File {
    File {
        path: path.into(),
        from: None,
        index,
        worktree,
        staged: None,
        changed: None,
    }
}

fn lines(added: u32, removed: u32) -> Counts {
    Counts {
        added: Some(added),
        removed: Some(removed),
    }
}

#[test]
fn each_state_goes_to_its_group_and_a_file_staged_in_part_to_two() {
    let renamed = File {
        from: Some("old.txt".into()),
        ..file("new.txt", Mark::Renamed, Mark::Unmodified)
    };
    let files = [
        file("f.txt", Mark::Modified, Mark::Modified),
        file("sp ace.txt", Mark::Untracked, Mark::Untracked),
        file("bin.dat", Mark::Added, Mark::Unmodified),
        renamed,
        file("both.rs", Mark::Conflicted, Mark::Conflicted),
        file("target", Mark::Ignored, Mark::Ignored),
    ];
    let (groups, _) = grouped(&files);
    assert_eq!(groups.conflicts, [change("both.rs", None, '!')]);
    assert_eq!(
        groups.staged,
        [
            change("bin.dat", None, 'A'),
            change("f.txt", None, 'M'),
            change("new.txt", Some("old.txt"), 'R'),
        ]
    );
    assert_eq!(
        groups.changes,
        [change("f.txt", None, 'M'), change("sp ace.txt", None, 'U')]
    );
}

#[test]
fn type_changes_copies_deletions_and_states_not_known_keep_a_letter() {
    let copied = File {
        from: Some("a.txt".into()),
        ..file("b.txt", Mark::Copied, Mark::Unmodified)
    };
    let files = [
        copied,
        file("link", Mark::TypeChanged, Mark::Unmodified),
        file("gone.txt", Mark::Unmodified, Mark::Deleted),
        file("newer.txt", Mark::Unmodified, Mark::Other),
    ];
    let (groups, _) = grouped(&files);
    assert_eq!(
        groups.staged,
        [
            change("b.txt", Some("a.txt"), 'C'),
            change("link", None, 'T')
        ]
    );
    assert_eq!(
        groups.changes,
        [
            change("gone.txt", None, 'D'),
            change("newer.txt", None, 'M')
        ]
    );
}

#[test]
fn each_groups_lines_are_counted_apart() {
    let files = [
        File {
            staged: Some(lines(2, 1)),
            changed: Some(lines(5, 0)),
            ..file("f.txt", Mark::Modified, Mark::Modified)
        },
        File {
            changed: Some(lines(3, 0)),
            ..file("n.txt", Mark::Untracked, Mark::Untracked)
        },
        // A binary file has no lines to count.
        file("bin.dat", Mark::Added, Mark::Unmodified),
    ];
    let (_, counted) = grouped(&files);
    assert_eq!(counted.staged.get("f.txt"), Some(&lines(2, 1)));
    assert_eq!(counted.tree.get("f.txt"), Some(&lines(5, 0)));
    assert_eq!(counted.untracked.get("n.txt"), Some(&lines(3, 0)));
    assert_eq!(counted.staged.get("bin.dat"), None);
}
