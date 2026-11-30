//! Tests of what a chat is told it can attach besides files: the uncommitted count with the
//! project folder's name, the session's terminal by its title, and the newest commits.

use serde_json::json;

use super::sources;
use crate::git::Commit;

#[test]
fn the_sources_say_the_changes_the_terminal_and_the_commits() {
    let commits = [Commit {
        sha: "0123abcd".into(),
        subject: "Fix the tree".into(),
        when: 1_764_460_800,
    }];
    assert_eq!(
        sources(Some((3, &commits)), "app", Some("zsh")),
        json!({
            "changes": {"count": 3, "folder": "app"},
            "terminal": {"title": "zsh"},
            "commits": [{"sha": "0123abcd", "subject": "Fix the tree", "when": 1_764_460_800}],
        })
    );
}

#[test]
fn before_git_is_read_and_with_no_terminal_there_is_nothing_to_attach() {
    assert_eq!(
        sources(None, "app", None),
        json!({"changes": {"count": 0, "folder": "app"}, "terminal": null, "commits": []})
    );
}
