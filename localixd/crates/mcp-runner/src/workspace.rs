//! Workspace & project MCP tools (`list_projects`, `use_workspace`): integrates with
//! `_ai.localix/projects/*`, warms fast file search, renders orientation snapshots (computer, cwd,
//! 1-line git summary, root entries), and automatically loads project instruction files.

mod format;

use std::fmt::Write as _;

use localixd_contracts::ext::files::FilesListResult;
use localixd_contracts::ext::git::GitStatusResult;
use localixd_contracts::ext::projects::{ProjectsListResult, ProjectsOpenResult};
use localixd_mcp::ToolResult;
use localixd_mcp::instructions::NO_INSTRUCTIONS_NOTE;
use localixd_mcp::text::{ProjectCandidate, match_project, resolve_path};
use serde_json::json;

use crate::client::RpcCallError;
use crate::instructions;
use crate::pool::{ComputerPool, Target};

/// Resolves startup `--project` / `--cwd` hints on `target`, opening the project best-effort.
///
/// # Errors
/// Returns a human-readable error if the requested project cannot be matched or path resolution
/// fails.
pub async fn resolve_initial_dir(
    target: &Target,
    project: Option<String>,
    cwd: Option<String>,
) -> Result<(Option<String>, Option<String>), String> {
    let mut base = target.info.home.clone();
    let has_project = project.is_some();
    if let Some(project_query) = project {
        let list: ProjectsListResult = target
            .client
            .call_typed("_ai.localix/projects/list", json!({}))
            .await
            .map_err(|error| error.message)?;
        let candidates: Vec<ProjectCandidate> = list
            .projects
            .iter()
            .map(|p| ProjectCandidate {
                path: p.path.as_str().to_owned(),
                name: p.name.clone(),
            })
            .collect();
        let picked = match_project(&project_query, &candidates)?;
        base = Some(picked.path.clone());
    }
    let chosen = match cwd {
        Some(raw) => Some(resolve_path(
            &raw,
            base.as_deref(),
            target.info.home.as_deref(),
        )?),
        None => base.filter(|_| has_project),
    };
    let opened = match &chosen {
        Some(dir) => target
            .client
            .call_typed::<ProjectsOpenResult>("_ai.localix/projects/open", json!({ "path": dir }))
            .await
            .ok()
            .map(|result| result.project.path.as_str().to_owned()),
        None => None,
    };
    Ok((chosen, opened))
}

pub(crate) async fn list_projects(target: &Target) -> Result<ToolResult, RpcCallError> {
    let result: ProjectsListResult = target
        .client
        .call_typed("_ai.localix/projects/list", json!({}))
        .await?;
    Ok(ToolResult::text(format::format_projects(
        target,
        &result.projects,
    )))
}

pub(crate) async fn use_workspace<P: ComputerPool>(
    pool: &P,
    computer: Option<String>,
    project: Option<String>,
    path: Option<String>,
) -> Result<ToolResult, RpcCallError> {
    let switching_computer_only = computer.is_some() && project.is_none() && path.is_none();
    let inspecting_only = computer.is_none() && project.is_none() && path.is_none();
    let target = match if inspecting_only {
        pool.resolve(None).await
    } else {
        pool.resolve_for_switch(computer).await
    } {
        Ok(target) => target,
        Err(why) => return Ok(ToolResult::error(why)),
    };
    let outcome = use_workspace_on(
        pool,
        &target,
        switching_computer_only,
        inspecting_only,
        project,
        path,
    )
    .await;
    if let Err(error) = &outcome
        && error.disconnected
    {
        pool.evict(target.device_id);
    }
    outcome
}

async fn use_workspace_on<P: ComputerPool>(
    pool: &P,
    target: &Target,
    switching_computer_only: bool,
    inspecting_only: bool,
    project: Option<String>,
    path: Option<String>,
) -> Result<ToolResult, RpcCallError> {
    if switching_computer_only {
        if let Err(why) = pool
            .commit_workspace(target.device_id.clone(), None, None)
            .await
        {
            return Ok(ToolResult::error(why));
        }
        return machine_overview(target).await;
    }
    if inspecting_only {
        return match target.cwd.clone() {
            Some(cwd) => workspace_snapshot(target, &cwd, None, None).await,
            None => machine_overview(target).await,
        };
    }
    let desired = match resolve_workspace_dir(target, project.as_deref(), path.as_deref()).await? {
        Ok(dir) => dir,
        Err(why) => return Ok(ToolResult::error(why)),
    };
    let listed: FilesListResult = target
        .client
        .call_typed(
            "_ai.localix/files/list",
            json!({ "root": desired, "path": "" }),
        )
        .await?;
    let (repo_root, opened_root) = open_project_best_effort(target, &desired).await?;
    if let Err(why) = pool
        .commit_workspace(target.device_id.clone(), Some(desired.clone()), opened_root)
        .await
    {
        return Ok(ToolResult::error(why));
    }
    workspace_snapshot(target, &desired, repo_root.as_deref(), Some(&listed)).await
}

async fn resolve_workspace_dir(
    target: &Target,
    project: Option<&str>,
    path: Option<&str>,
) -> Result<Result<String, String>, RpcCallError> {
    let base = match project {
        Some(query) => {
            let list: ProjectsListResult = target
                .client
                .call_typed("_ai.localix/projects/list", json!({}))
                .await?;
            let candidates: Vec<ProjectCandidate> = list
                .projects
                .iter()
                .map(|item| ProjectCandidate {
                    path: item.path.as_str().to_owned(),
                    name: item.name.clone(),
                })
                .collect();
            match match_project(query, &candidates) {
                Ok(found) => found.path.clone(),
                Err(why) => return Ok(Err(why)),
            }
        }
        None => match path {
            Some(raw) => {
                return Ok(resolve_path(
                    raw,
                    target.base_dir(),
                    target.info.home.as_deref(),
                ));
            }
            None => {
                return Ok(target.base_dir().map(str::to_owned).ok_or_else(|| {
                    "no active working directory or home directory: pass `path` explicitly"
                        .to_owned()
                }));
            }
        },
    };
    match path {
        Some(sub) => Ok(resolve_path(sub, Some(&base), target.info.home.as_deref())),
        None => Ok(Ok(base)),
    }
}

async fn open_project_best_effort(
    target: &Target,
    dir: &str,
) -> Result<(Option<String>, Option<String>), RpcCallError> {
    let result = target
        .client
        .call_typed::<ProjectsOpenResult>("_ai.localix/projects/open", json!({ "path": dir }))
        .await;
    match result {
        Ok(opened) => {
            let root = opened.project.path.as_str().to_owned();
            let repo = opened.project.repo.then(|| root.clone());
            Ok((repo, Some(root)))
        }
        Err(error) if error.disconnected => Err(error),
        Err(_) => Ok((None, None)),
    }
}

async fn machine_overview(target: &Target) -> Result<ToolResult, RpcCallError> {
    let list: ProjectsListResult = target
        .client
        .call_typed("_ai.localix/projects/list", json!({}))
        .await?;
    let mut out = format::format_header(target, target.base_dir().unwrap_or("(unset)"));
    out.push_str("\n\nprojects:\n");
    out.push_str(&format::format_projects(target, &list.projects));
    Ok(ToolResult::text(out))
}

async fn workspace_snapshot(
    target: &Target,
    cwd: &str,
    known_repo: Option<&str>,
    prefetched: Option<&FilesListResult>,
) -> Result<ToolResult, RpcCallError> {
    let mut out = format::format_header(target, cwd);
    if let Some(line) = git_summary_line(target, cwd).await? {
        let _infallible = write!(out, "\ngit: {line}");
    }
    let repo_root = match known_repo {
        Some(root) => Some(root.to_owned()),
        None => open_project_best_effort(target, cwd).await?.0,
    };
    let fetched;
    let listed = if let Some(entries) = prefetched {
        Some(entries)
    } else {
        fetched = target
            .client
            .call_typed::<FilesListResult>(
                "_ai.localix/files/list",
                json!({ "root": cwd, "path": "" }),
            )
            .await
            .ok();
        fetched.as_ref()
    };
    if let Some(listed) = listed {
        format::append_entries(&mut out, listed);
    }
    let blocks = instructions::load(target, repo_root.as_deref(), cwd).await?;
    out.push_str("\n\n");
    if blocks.is_empty() {
        out.push_str(NO_INSTRUCTIONS_NOTE);
    } else {
        out.push_str(&blocks.join("\n\n"));
    }
    Ok(ToolResult::text(out))
}

async fn git_summary_line(target: &Target, cwd: &str) -> Result<Option<String>, RpcCallError> {
    let result = target
        .client
        .call_typed::<GitStatusResult>(
            "_ai.localix/git/status",
            json!({ "root": cwd, "counts": true }),
        )
        .await;
    match result {
        Ok(status) if status.repository => Ok(Some(format::format_git_summary(&status))),
        Err(error) if error.disconnected => Err(error),
        Ok(_) | Err(_) => Ok(None),
    }
}
