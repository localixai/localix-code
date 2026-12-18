//! Shared path resolution and parent-directory creation helpers over `_ai.localix/files/*`,
//! used by `apply_patch` and `localix://file/{path}` resources.

use localixd_mcp::text::{resolve_path, split_parent};
use serde_json::json;

use crate::client::RpcCallError;
use crate::pool::Target;

/// Resolves a working directory path (`workdir`), defaulting to `target.base_dir()`.
pub(crate) fn resolve_workdir(target: &Target, workdir: Option<&str>) -> Result<String, String> {
    match workdir {
        Some(raw) => resolve_path(raw, target.base_dir(), target.info.home.as_deref()),
        None => target.base_dir().map(str::to_owned).ok_or_else(|| {
            "no active working directory or home directory: call `workspace(action=\"use\")` or \
             pass `workdir` explicitly"
                .to_owned()
        }),
    }
}

/// Resolves a file path into `(parent_dir, entry_name, canonical_abs_path)`.
pub(crate) fn resolve_entry(
    target: &Target,
    raw_path: &str,
) -> Result<(String, String, String), String> {
    let abs = resolve_path(raw_path, target.base_dir(), target.info.home.as_deref())?;
    let (parent, name) = split_parent(&abs)
        .ok_or_else(|| format!("`{raw_path}` is a root directory, not a file"))?;
    Ok((parent, name, abs))
}

/// Walks up from `dir` to find an existing ancestor folder and creates the missing suffix with
/// `_ai.localix/files/mkdir`.
pub(crate) async fn ensure_parent(
    target: &Target,
    dir: &str,
) -> Result<Result<(), ()>, RpcCallError> {
    let mut current = dir.to_owned();
    let mut suffix: Vec<String> = Vec::new();
    while let Some((parent, name)) = split_parent(&current) {
        suffix.push(name);
        let rel = suffix.iter().rev().cloned().collect::<Vec<_>>().join("/");
        match target
            .client
            .call(
                "_ai.localix/files/mkdir",
                json!({ "root": parent, "path": rel }),
            )
            .await
        {
            Ok(_) => return Ok(Ok(())),
            Err(error) if error.disconnected => return Err(error),
            Err(_) => {
                if parent == "/" {
                    break;
                }
                current = parent;
            }
        }
    }
    Ok(Err(()))
}
