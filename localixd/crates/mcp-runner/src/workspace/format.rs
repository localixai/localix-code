//! Formatting helpers for `list_projects` and `use_workspace` orientation snapshots.

use std::fmt::Write as _;

use localixd_contracts::ext::files::{FileKind, FilesListResult};
use localixd_contracts::ext::git::{GitState, GitStatusResult};
use localixd_contracts::ext::projects::Project;
use localixd_contracts::wire::Open;

use crate::pool::Target;

/// Maximum top-level entries included in a `use_workspace` orientation snapshot.
const MAX_PREVIEW_ENTRIES: usize = 40;

pub(super) fn format_header(target: &Target, cwd: &str) -> String {
    let locality = if target.device_id.is_some() {
        "remote"
    } else {
        "local"
    };
    format!(
        "workspace: {} ({}/{}) [{locality}]\ncwd: {cwd}",
        target.info.name.as_str(),
        target.info.os,
        target.info.arch
    )
}

pub(super) fn format_git_summary(status: &GitStatusResult) -> String {
    let branch = status.branch.as_deref().unwrap_or("(detached)");
    let (mut staged, mut unstaged, mut untracked) = (0_usize, 0_usize, 0_usize);
    for file in &status.files {
        match &file.worktree {
            Open::Known(GitState::Untracked) => untracked = untracked.saturating_add(1),
            Open::Known(GitState::Unmodified | GitState::Ignored) => {}
            Open::Known(_) | Open::Unknown(_) => unstaged = unstaged.saturating_add(1),
        }
        match &file.index {
            Open::Known(GitState::Unmodified | GitState::Untracked | GitState::Ignored) => {}
            Open::Known(_) | Open::Unknown(_) => staged = staged.saturating_add(1),
        }
    }
    let mut summary = branch.to_owned();
    if status.upstream.is_some() {
        let ahead = u64::from(status.ahead);
        let behind = u64::from(status.behind);
        if ahead > 0 || behind > 0 {
            let _infallible = write!(summary, " (↑{ahead} ↓{behind})");
        }
    }
    if staged == 0 && unstaged == 0 && untracked == 0 {
        summary.push_str(" (clean)");
    } else {
        let mut parts = Vec::new();
        if staged > 0 {
            parts.push(format!("+{staged} staged"));
        }
        if unstaged > 0 {
            parts.push(format!("~{unstaged} modified"));
        }
        if untracked > 0 {
            parts.push(format!("?{untracked} untracked"));
        }
        let _infallible = write!(summary, " ({})", parts.join(", "));
    }
    summary
}

pub(super) fn append_entries(out: &mut String, listed: &FilesListResult) {
    if listed.entries.is_empty() {
        out.push_str("\n\nentries: (empty directory)");
        return;
    }
    let total = listed
        .entries
        .len()
        .saturating_add(usize::try_from(listed.more.map_or(0, u64::from)).unwrap_or(0));
    let shown = listed.entries.len().min(MAX_PREVIEW_ENTRIES);
    let _infallible = write!(out, "\n\nentries ({shown} of {total}):");
    for entry in listed.entries.iter().take(MAX_PREVIEW_ENTRIES) {
        match &entry.kind {
            Open::Known(FileKind::Dir) => {
                let _infallible = write!(out, "\n  {}/", entry.name);
            }
            Open::Known(FileKind::File) => {
                let size = entry.size.map_or(0, u64::from);
                let _infallible = write!(out, "\n  {}  {size}", entry.name);
            }
            Open::Known(FileKind::Link | FileKind::Other) | Open::Unknown(_) => {
                let _infallible = write!(out, "\n  {}", entry.name);
            }
        }
    }
}

pub(super) fn format_projects(target: &Target, projects: &[Project]) -> String {
    if projects.is_empty() {
        return "No projects listed yet on this computer. Pass `path` to `workspace(action=\"use\")` \
                to open a directory."
            .to_owned();
    }
    let active = target.cwd.as_deref();
    let mut out = String::new();
    for project in projects {
        let root = project.path.as_str();
        let pin = if project.pinned { "* " } else { "  " };
        let git = if project.repo { " (git)" } else { "" };
        let is_active = active.is_some_and(|cwd| {
            cwd == root
                || cwd
                    .strip_prefix(root)
                    .is_some_and(|rest| rest.starts_with('/'))
        });
        let mark = if is_active { " [active]" } else { "" };
        let _infallible = writeln!(out, "{pin}{} — {root}{git}{mark}", project.name);
    }
    if out.ends_with('\n') {
        let _popped = out.pop();
    }
    out
}
