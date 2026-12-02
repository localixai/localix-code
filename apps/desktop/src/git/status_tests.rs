//! Tests of `status`, from what `git status --porcelain=v2 --branch -z` prints: each letter goes
//! to its group, a file staged in part is in two, renames keep where they came from, and the
//! branch line says how far the upstream is.

use super::{Change, Head, parse};

fn change(path: &str, from: Option<&str>, status: char) -> Change {
    Change {
        path: path.into(),
        from: from.map(Into::into),
        status,
    }
}

/// Real output of Git 2.50 for a repository with a staged rename, a file staged in part, a
/// staged binary file, an untracked file with a space, and one in conflict.
const MIXED: &str = concat!(
    "# branch.oid f3fcd36f215734084cefe5f515a7c64f0df8b30e\0",
    "# branch.head main\0",
    "# branch.upstream origin/main\0",
    "# branch.ab +2 -1\0",
    "1 A. N... 000000 100644 100644 0000000000000000000000000000000000000000 ",
    "bdc955b7b2e610ad5a72302b139a2e6cb325519a bin.dat\0",
    "1 MM N... 100644 100644 100644 de980441c3ab03a8c07dda1ad27b8a11f39deb1e ",
    "a7bc997ebe8cf84988b83d2e83f1d193124fe593 f.txt\0",
    "2 R. N... 100644 100644 100644 587be6b4c3f93f93c489c0111bba5596147a26cb ",
    "587be6b4c3f93f93c489c0111bba5596147a26cb R100 new.txt\0old.txt\0",
    "? sp ace.txt\0",
    "u UU N... 100644 100644 100644 100644 aaa bbb ccc both.rs\0",
);

#[test]
fn each_letter_goes_to_its_group_and_a_file_staged_in_part_to_two() {
    let read = parse(MIXED, "");
    assert_eq!(read.head, Head::Branch("main".into()));
    assert_eq!(read.oid.as_deref(), Some("f3fcd36"));
    assert_eq!(read.upstream.as_deref(), Some("origin/main"));
    assert_eq!((read.ahead, read.behind), (2, 1));
    assert_eq!(read.groups.conflicts, [change("both.rs", None, '!')]);
    assert_eq!(
        read.groups.staged,
        [
            change("bin.dat", None, 'A'),
            change("f.txt", None, 'M'),
            change("new.txt", Some("old.txt"), 'R'),
        ]
    );
    assert_eq!(
        read.groups.changes,
        [change("f.txt", None, 'M'), change("sp ace.txt", None, 'U')]
    );
}

#[test]
fn a_detached_head_and_an_unborn_branch_are_told_apart() {
    let detached = parse("# branch.oid 0123456789ab\0# branch.head (detached)\0", "");
    assert_eq!(detached.head, Head::Detached);
    assert_eq!(detached.oid.as_deref(), Some("0123456"));
    let unborn = parse("# branch.oid (initial)\0# branch.head main\0? a\0", "");
    assert_eq!(unborn.head, Head::Branch("main".into()));
    assert_eq!(unborn.oid, None);
    assert_eq!(unborn.upstream, None);
}

#[test]
fn a_project_inside_the_repository_sees_its_own_paths_only() {
    let read = parse(
        concat!(
            "1 .D N... 100644 100644 000000 aaa aaa app/gone.rs\0",
            "? app/new\nline.rs\0",
            "? other.txt\0",
            "2 R. N... 100644 100644 100644 aaa aaa R90 app/to.rs\0lib/from.rs\0",
        ),
        "app/",
    );
    assert_eq!(
        read.groups.staged,
        [change("to.rs", Some("lib/from.rs"), 'R')]
    );
    assert_eq!(
        read.groups.changes,
        [
            change("gone.rs", None, 'D'),
            change("new\nline.rs", None, 'U')
        ]
    );
}

#[test]
fn type_changes_copies_and_worktree_renames_keep_their_letters() {
    let read = parse(
        concat!(
            "1 T. N... 100644 120000 120000 aaa bbb link\0",
            "2 C. N... 100644 100644 100644 aaa aaa C75 copy.rs\0orig.rs\0",
            "2 .R N... 100644 100644 100644 aaa aaa R100 moved.rs\0was.rs\0",
            "! ignored.log\0",
        ),
        "",
    );
    assert_eq!(
        read.groups.staged,
        [
            change("copy.rs", Some("orig.rs"), 'C'),
            change("link", None, 'T')
        ]
    );
    assert_eq!(
        read.groups.changes,
        [change("moved.rs", Some("was.rs"), 'R')]
    );
}

#[test]
fn records_it_does_not_know_are_passed_over() {
    let read = parse("# stash 3\0junk\0\0? kept\0", "");
    assert_eq!(read.groups.changes, [change("kept", None, 'U')]);
}
