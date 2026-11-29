//! The Git summary counts entries, not headers, and labels a detached checkout.

use super::*;

#[test]
fn reads_branch_and_changed_entries_without_counting_git_headers() {
    let found = parse(
        concat!(
            "# branch.oid c165\0# branch.head feature/ui\0# branch.ab +2 -1\0",
            "1 .M N... 100644 100644 100644 aaa bbb a file\0",
            "2 R. N... 100644 100644 100644 aaa bbb R100 renamed\0? old\0",
            "? new\nfile\0",
            "u UU N... 100644 100644 100644 100644 aaa bbb ccc conflict\0",
        ),
        "",
    );
    assert_eq!(found.branch, "feature/ui");
    assert_eq!(found.changed, 4);
    assert_eq!(
        found
            .entries
            .iter()
            .map(|item| (item.path.as_str(), item.code.as_str()))
            .collect::<Vec<_>>(),
        [
            ("a file", "M"),
            ("renamed", "R"),
            ("new\nfile", "?"),
            ("conflict", "U")
        ]
    );
    assert_eq!(
        parse("# branch.head (detached)\0", "").branch,
        "Detached HEAD"
    );
}

#[test]
fn a_project_inside_a_worktree_uses_paths_relative_to_its_folder() {
    let status = parse("? src/item.rs\0? sibling.txt\0", "src/");
    assert_eq!(status.changed, 1);
    assert_eq!(status.entries[0].path, "item.rs");
}
