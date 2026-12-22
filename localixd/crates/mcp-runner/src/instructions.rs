//! Loads project instruction files (`AGENTS.override.md`, `AGENTS.md`, etc.) from a repository
//! root down to the active working directory over `_ai.localix/files/read`, expanding `@path`
//! imports up to [`IMPORT_MAX_DEPTH`] with cycle protection and strict byte budgets. An import is a
//! file of the project itself: whoever wrote the project does not choose what else is read here.

use std::collections::BTreeSet;

use localixd_contracts::ext::files::FilesReadResult;
use localixd_mcp::instructions::{
    IMPORT_MAX_DEPTH, INSTRUCTION_FILE_LIMIT, INSTRUCTION_TOTAL_LIMIT, candidate_names,
    format_instruction_block, parse_import_target,
};
use serde_json::json;

use crate::client::RpcCallError;
use crate::paths::{self, dir_chain, inside, split_parent};
use crate::pool::Target;

/// Reads instruction files along `repo_root -> cwd` and returns formatted `<project_instructions>`
/// blocks within [`INSTRUCTION_TOTAL_LIMIT`].
pub(crate) async fn load(
    target: &Target,
    repo_root: Option<&str>,
    cwd: &str,
) -> Result<Vec<String>, RpcCallError> {
    let names = candidate_names();
    if names.is_empty() {
        return Ok(Vec::new());
    }
    let chain = dir_chain(target.paths(), repo_root, cwd);
    // The project's root: the repository's when `cwd` is in it, else `cwd`.
    let Some(project) = chain.first().cloned() else {
        return Ok(Vec::new());
    };
    let mut remaining = INSTRUCTION_TOTAL_LIMIT;
    let mut blocks = Vec::new();
    for dir in chain {
        if remaining == 0 {
            break;
        }
        let Some((path, raw)) = read_first_in_dir(target, &dir, &names).await? else {
            continue;
        };
        let mut seen = BTreeSet::from([path.clone()]);
        let place = Place {
            project: &project,
            dir: &dir,
        };
        let expanded = expand_imports(target, &raw, place, &mut seen, IMPORT_MAX_DEPTH).await?;
        let limit = INSTRUCTION_FILE_LIMIT.min(remaining);
        if let Some((block, used)) = format_instruction_block(&path, &expanded, limit) {
            remaining = remaining.saturating_sub(used);
            blocks.push(block);
        }
    }
    Ok(blocks)
}

async fn read_first_in_dir(
    target: &Target,
    dir: &str,
    names: &[String],
) -> Result<Option<(String, String)>, RpcCallError> {
    for name in names {
        if let Some(text) = read_optional(target, dir, name).await? {
            return Ok(Some((paths::join(target.paths(), dir, name), text)));
        }
    }
    Ok(None)
}

async fn read_optional(
    target: &Target,
    root: &str,
    path: &str,
) -> Result<Option<String>, RpcCallError> {
    let result = target
        .client
        .call_typed::<FilesReadResult>(
            "_ai.localix/files/read",
            json!({ "root": root, "path": path }),
        )
        .await;
    match result {
        Ok(read) if !read.binary && !read.too_large => Ok(read.text),
        Err(error) if error.disconnected => Err(error),
        Ok(_) | Err(_) => Ok(None),
    }
}

/// Where a text with imports stands.
#[derive(Clone, Copy)]
struct Place<'a> {
    /// The project's root, which every import stays in.
    project: &'a str,
    /// The text's own folder, which its relative imports are from.
    dir: &'a str,
}

/// `text` with each line that imports a file of the project replaced by that file's text. A line
/// that names no such file (one outside the project too) stays as written. The file is read from
/// the project's root, so the daemon refuses one a link leads out of it.
fn expand_imports<'a>(
    target: &'a Target,
    text: &'a str,
    place: Place<'a>,
    seen: &'a mut BTreeSet<String>,
    depth: usize,
) -> std::pin::Pin<Box<dyn Future<Output = Result<String, RpcCallError>> + Send + 'a>> {
    Box::pin(async move {
        let mut out = String::new();
        for line in text.lines() {
            let Some(import_target) = parse_import_target(line) else {
                out.push_str(line);
                out.push('\n');
                continue;
            };
            if depth == 0 {
                continue;
            }
            let home = target.info.home.as_deref();
            let resolved =
                paths::resolve(target.paths(), import_target, Some(place.dir), home).ok();
            if resolved.as_ref().is_some_and(|path| seen.contains(path)) {
                continue;
            }
            let read = match &resolved {
                Some(path) => read_import(target, place.project, path).await?,
                None => None,
            };
            if let (Some(path), Some((inner, dir))) = (resolved, read) {
                seen.insert(path);
                let place = Place { dir: &dir, ..place };
                let nested = expand_imports(target, &inner, place, seen, depth - 1).await?;
                out.push_str(nested.trim_end());
            } else {
                out.push_str(line);
            }
            out.push('\n');
        }
        Ok(out)
    })
}

/// The text of the file at `path` and its folder; none when it is outside `project` or unread.
async fn read_import(
    target: &Target,
    project: &str,
    path: &str,
) -> Result<Option<(String, String)>, RpcCallError> {
    let paths = target.paths();
    let (Some(rest), Some((dir, _name))) =
        (inside(paths, path, project), split_parent(paths, path))
    else {
        return Ok(None);
    };
    let text = read_optional(target, project, &rest).await?;
    Ok(text.map(|text| (text, dir)))
}
