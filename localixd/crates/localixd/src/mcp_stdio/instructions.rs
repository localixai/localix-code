//! Loads project instruction files (`AGENTS.override.md`, `AGENTS.md`, etc.) from a repository
//! root down to the active working directory over `_ai.localix/files/read`, expanding `@path`
//! imports up to [`IMPORT_MAX_DEPTH`] with cycle protection and strict byte budgets.

use std::collections::BTreeSet;

use localixd_contracts::ext::files::FilesReadResult;
use localixd_mcp::instructions::{
    IMPORT_MAX_DEPTH, INSTRUCTION_FILE_LIMIT, INSTRUCTION_TOTAL_LIMIT, candidate_names, dir_chain,
    format_instruction_block, parse_import_target,
};
use localixd_mcp::text::{resolve_path, split_parent};
use serde_json::json;

use super::client::RpcCallError;
use super::pool::Target;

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
    let chain = dir_chain(repo_root, cwd);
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
        let expanded = expand_imports(target, &raw, &dir, &mut seen, IMPORT_MAX_DEPTH).await?;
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
            let full = if dir == "/" {
                format!("/{name}")
            } else {
                format!("{}/{name}", dir.trim_end_matches('/'))
            };
            return Ok(Some((full, text)));
        }
    }
    Ok(None)
}

async fn read_optional(
    target: &Target,
    root: &str,
    name: &str,
) -> Result<Option<String>, RpcCallError> {
    let result = target
        .client
        .call_typed::<FilesReadResult>(
            "_ai.localix/files/read",
            json!({ "root": root, "path": name }),
        )
        .await;
    match result {
        Ok(read) if !read.binary && !read.too_large => Ok(read.text),
        Err(error) if error.disconnected => Err(error),
        Ok(_) | Err(_) => Ok(None),
    }
}

fn expand_imports<'a>(
    target: &'a Target,
    text: &'a str,
    dir: &'a str,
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
            let Ok(resolved) = resolve_path(import_target, Some(dir), target.info.home.as_deref())
            else {
                out.push_str(line);
                out.push('\n');
                continue;
            };
            if seen.contains(&resolved) {
                continue;
            }
            let Some((parent, name)) = split_parent(&resolved) else {
                out.push_str(line);
                out.push('\n');
                continue;
            };
            if let Some(inner) = read_optional(target, &parent, &name).await? {
                seen.insert(resolved);
                let nested = expand_imports(target, &inner, &parent, seen, depth - 1).await?;
                out.push_str(nested.trim_end());
                out.push('\n');
            } else {
                out.push_str(line);
                out.push('\n');
            }
        }
        Ok(out)
    })
}
