//! Tests of what a chat is told it can attach besides files: the uncommitted count with the
//! project folder's name, the session's terminal by its title, and the newest commits.

use serde_json::json;

use super::{Chips, from_project, sources};
use crate::git::Commit;

#[test]
fn the_sources_say_the_changes_the_terminal_and_the_commits() {
    let commits = [Commit {
        sha: "0123abcd".into(),
        subject: "Fix the tree".into(),
        when: 1_764_460_800,
    }];
    assert_eq!(
        sources(Some((3, &commits)), None, "app", Some("zsh")),
        json!({
            "changes": {"count": 3, "folder": "app"},
            "terminal": {"title": "zsh"},
            "commits": [{"sha": "0123abcd", "subject": "Fix the tree", "when": 1_764_460_800}],
            "git": null,
        })
    );
}

#[test]
fn before_git_is_read_and_with_no_terminal_there_is_nothing_to_attach() {
    assert_eq!(
        sources(None, None, "app", None),
        json!({"changes": {"count": 0, "folder": "app"}, "terminal": null, "commits": [], "git": null})
    );
}

#[test]
fn the_chips_say_the_branch_the_branches_and_the_lines_changed() {
    let chips = Chips {
        branch: Some("main"),
        head: Some("0123abcdef"),
        ahead: 2,
        behind: 1,
        branches: vec!["main", "fix-tree"],
        lines: Some((120, 34)),
    };
    assert_eq!(
        sources(Some((5, &[])), Some(chips), "app", None)["git"],
        json!({"branch": "main", "head": "0123abc", "ahead": 2, "behind": 1,
            "branches": ["main", "fix-tree"],
            "added": 120, "removed": 34})
    );
    // Detached, and more files changed than were counted: the commit, and no lines.
    let detached = Chips {
        branch: None,
        head: Some("0123abcdef"),
        ahead: 0,
        behind: 0,
        branches: vec!["main"],
        lines: None,
    };
    assert_eq!(
        sources(Some((900, &[])), Some(detached), "app", None)["git"],
        json!({"branch": null, "head": "0123abc", "ahead": 0, "behind": 0, "branches": ["main"],
            "added": null, "removed": null})
    );
}

#[test]
fn a_turns_changes_name_their_files_from_the_project_and_one_outside_whole() {
    let changes =
        json!({"title": "t", "files": [{"path": "/w/shop/src/a.ts"}, {"path": "/elsewhere/b.ts"}]});
    let shown = from_project(&changes, std::path::Path::new("/w/shop"));
    assert_eq!(shown["files"][0]["path"], "src/a.ts");
    assert_eq!(shown["files"][1]["path"], "/elsewhere/b.ts");
    assert_eq!(shown["title"], "t");
}

#[test]
fn an_attached_terminal_names_its_tab_and_how_the_agent_drives_it_its_lines_trimmed() {
    let said = super::terminal_said("t3", "npm run dev", "$ npm run dev\nready on :3000\n\n\n");
    assert!(said.starts_with("Terminal t3 (npm run dev)"), "{said}");
    assert!(said.contains(r#""action":"interact","tab":"t3""#), "{said}");
    assert!(said.ends_with("$ npm run dev\nready on :3000"), "{said}");
}
