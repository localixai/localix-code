//! Read-only git MCP tools (`--tools full`) backed by `localixd`'s `_ai.localix/git/*`.

use std::fmt::Write as _;

use localixd_contracts::ext::git::{GitLogResult, GitPatchResult, GitState, GitStatusResult};
use localixd_contracts::wire::Open;
use localixd_mcp::ToolResult;
use localixd_mcp::text::{resolve_path, truncate_output};
use serde_json::json;

use super::client::RpcCallError;
use super::pool::Target;

pub(crate) async fn status(target: &Target, raw_path: &str) -> Result<ToolResult, RpcCallError> {
    let root = match resolve_path(raw_path, target.info.home.as_deref()) {
        Ok(path) => path,
        Err(why) => return Ok(ToolResult::error(why)),
    };
    let status: GitStatusResult = target
        .client
        .call_typed(
            "_ai.localix/git/status",
            json!({ "root": root, "counts": true }),
        )
        .await?;
    if !status.repository {
        return Ok(ToolResult::error(format!(
            "`{root}` is not a git repository"
        )));
    }
    let mut out = String::new();
    let branch = status.branch.as_deref().unwrap_or("(detached)");
    let _infallible = writeln!(out, "branch: {branch}");
    if let Some(upstream) = &status.upstream {
        let _infallible = writeln!(
            out,
            "upstream: {upstream} (ahead {}, behind {})",
            u64::from(status.ahead),
            u64::from(status.behind)
        );
    }
    if status.files.is_empty() {
        out.push_str("working tree clean");
    } else {
        for file in &status.files {
            let _infallible = writeln!(
                out,
                "{}{}  {}",
                state_char(&file.index),
                state_char(&file.worktree),
                file.path
            );
        }
        if status.truncated {
            out.push_str("[... more changed files omitted ...]");
        } else if out.ends_with('\n') {
            let _popped = out.pop();
        }
    }
    Ok(ToolResult::text(out))
}

pub(crate) async fn diff(
    target: &Target,
    raw_path: &str,
    staged: bool,
    base: Option<&str>,
) -> Result<ToolResult, RpcCallError> {
    if staged && base.is_some() {
        return Ok(ToolResult::error(
            "`staged` and `base` cannot be used together",
        ));
    }
    let root = match resolve_path(raw_path, target.info.home.as_deref()) {
        Ok(path) => path,
        Err(why) => return Ok(ToolResult::error(why)),
    };
    let params = match base {
        Some(branch) => json!({ "root": root, "base": branch }),
        None => json!({ "root": root, "staged": staged }),
    };
    let patch: GitPatchResult = target
        .client
        .call_typed("_ai.localix/git/patch", params)
        .await?;
    let mut out = truncate_output(&patch.patch);
    if !patch.untracked.is_empty() {
        if !out.is_empty() {
            out.push_str("\n\n");
        }
        out.push_str("untracked:\n");
        for file in &patch.untracked {
            let _infallible = writeln!(out, "  {file}");
        }
        if out.ends_with('\n') {
            let _popped = out.pop();
        }
    }
    if out.is_empty() {
        "(no changes)".clone_into(&mut out);
    }
    Ok(ToolResult::text(out))
}

pub(crate) async fn log(
    target: &Target,
    raw_path: &str,
    limit: u64,
) -> Result<ToolResult, RpcCallError> {
    let root = match resolve_path(raw_path, target.info.home.as_deref()) {
        Ok(path) => path,
        Err(why) => return Ok(ToolResult::error(why)),
    };
    let log: GitLogResult = target
        .client
        .call_typed(
            "_ai.localix/git/log",
            json!({ "root": root, "limit": limit }),
        )
        .await?;
    if log.commits.is_empty() {
        return Ok(ToolResult::text("(no commits)"));
    }
    let mut out = String::new();
    for commit in &log.commits {
        let short: String = commit.hash.chars().take(10).collect();
        let _infallible = writeln!(
            out,
            "{short}  {}  {}  {}",
            commit.date, commit.author, commit.subject
        );
    }
    if out.ends_with('\n') {
        let _popped = out.pop();
    }
    Ok(ToolResult::text(out))
}

const fn state_char(state: &Open<GitState>) -> char {
    match state {
        Open::Known(GitState::Unmodified) => ' ',
        Open::Known(GitState::Modified) => 'M',
        Open::Known(GitState::Added) => 'A',
        Open::Known(GitState::Deleted) => 'D',
        Open::Known(GitState::Renamed) => 'R',
        Open::Known(GitState::Copied) => 'C',
        Open::Known(GitState::TypeChanged) => 'T',
        Open::Known(GitState::Untracked) => '?',
        Open::Known(GitState::Ignored) => '!',
        Open::Known(GitState::Conflicted) => 'U',
        Open::Unknown(_) => '*',
    }
}
