//! The `workspace` MCP tool's projects and folders (`action="projects"`, `action="use"`): integrates
//! with `_ai.localix/projects/*`, warms fast file search, renders orientation snapshots (computer, cwd,
//! 1-line git summary, root entries), and automatically loads project instruction files.

mod format;

use std::fmt::Write as _;

use localixd_contracts::ext::files::FilesListResult;
use localixd_contracts::ext::git::GitStatusResult;
use localixd_contracts::ext::projects::{ProjectsListResult, ProjectsOpenResult};
use localixd_mcp::ToolResult;
use localixd_mcp::instructions::NO_INSTRUCTIONS_NOTE;
use serde_json::json;

use crate::client::RpcCallError;
use crate::instructions;
use crate::paths::{self, match_project};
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
        let found = project_path(target, &project_query).await;
        base = Some(found.map_err(|error| error.message)?);
    }
    let chosen = match cwd {
        Some(raw) => Some(paths::resolve(
            target.paths(),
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
    let named = computer.is_some();
    let target = if named || project.is_some() || path.is_some() {
        pool.resolve_for_switch(computer).await
    } else {
        pool.resolve(None).await
    }?;
    let outcome = use_workspace_on(pool, &target, named, project.as_deref(), path.as_deref()).await;
    if let Err(error) = &outcome
        && error.disconnected
    {
        pool.evict(target.device_id);
    }
    outcome
}

/// Goes to the folder that `project` and `path` name on `target`. With neither, goes to the
/// computer alone when it was `named`, else only says where the agent stands.
async fn use_workspace_on<P: ComputerPool>(
    pool: &P,
    target: &Target,
    named: bool,
    project: Option<&str>,
    path: Option<&str>,
) -> Result<ToolResult, RpcCallError> {
    let desired = match (project, path) {
        (None, None) if named => {
            pool.commit_workspace(target.device_id.clone(), None, None)
                .await?;
            return machine_overview(target).await;
        }
        (None, None) => return inspect(target).await,
        (None, Some(path)) => target.resolve_path(path)?,
        (Some(query), path) => {
            let root = project_path(target, query).await?;
            let home = target.info.home.as_deref();
            match path {
                Some(sub) => paths::resolve(target.paths(), sub, Some(&root), home)?,
                None => root,
            }
        }
    };
    let listed = list_root(target, &desired).await?;
    let (repo_root, opened_root) = open_project_best_effort(target, &desired).await?;
    pool.commit_workspace(target.device_id.clone(), Some(desired.clone()), opened_root)
        .await?;
    workspace_snapshot(target, &desired, repo_root.as_deref(), Some(&listed)).await
}

/// Where the agent stands on `target`: its folder there, else the computer.
async fn inspect(target: &Target) -> Result<ToolResult, RpcCallError> {
    let Some(cwd) = target.cwd.as_deref() else {
        return machine_overview(target).await;
    };
    let (repo_root, _) = open_project_best_effort(target, cwd).await?;
    let listed = list_root(target, cwd).await.ok();
    workspace_snapshot(target, cwd, repo_root.as_deref(), listed.as_ref()).await
}

/// The path of the project an agent named ([`match_project`]).
async fn project_path(target: &Target, query: &str) -> Result<String, RpcCallError> {
    let list: ProjectsListResult = target
        .client
        .call_typed("_ai.localix/projects/list", json!({}))
        .await?;
    Ok(match_project(target.paths(), query, &list.projects)?.to_owned())
}

async fn list_root(target: &Target, dir: &str) -> Result<FilesListResult, RpcCallError> {
    target
        .client
        .call_typed("_ai.localix/files/list", json!({ "root": dir, "path": "" }))
        .await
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
    repo_root: Option<&str>,
    listed: Option<&FilesListResult>,
) -> Result<ToolResult, RpcCallError> {
    let mut out = format::format_header(target, cwd);
    if let Some(line) = git_summary_line(target, cwd).await? {
        let _infallible = write!(out, "\ngit: {line}");
    }
    if let Some(listed) = listed {
        format::append_entries(&mut out, listed);
    }
    let blocks = instructions::load(target, repo_root, cwd).await?;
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
