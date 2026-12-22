//! Shared path resolution and parent-directory creation helpers over `_ai.localix/files/*`,
//! used by `apply_patch` and `localix://file/{path}` resources.

use serde_json::json;

use crate::client::RpcCallError;
use crate::paths::split_parent;
use crate::pool::Target;

/// Resolves a working directory path (`workdir`), defaulting to `target.base_dir()`.
pub(crate) fn resolve_workdir(target: &Target, workdir: Option<&str>) -> Result<String, String> {
    match workdir {
        Some(raw) => target.resolve_path(raw),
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
    let abs = target.resolve_path(raw_path)?;
    let (parent, name) = split_parent(target.paths(), &abs)
        .ok_or_else(|| format!("`{raw_path}` is a root directory, not a file"))?;
    Ok((parent, name, abs))
}

/// Walks up from `dir` to find an existing ancestor folder and creates the missing suffix with
/// `_ai.localix/files/mkdir`; whether it could.
pub(crate) async fn ensure_parent(target: &Target, dir: &str) -> Result<bool, RpcCallError> {
    let mut current = dir.to_owned();
    let mut suffix: Vec<String> = Vec::new();
    while let Some((parent, name)) = split_parent(target.paths(), &current) {
        suffix.push(name);
        let rel = suffix.iter().rev().cloned().collect::<Vec<_>>().join("/");
        let params = json!({ "root": parent, "path": rel });
        match target.client.call("_ai.localix/files/mkdir", params).await {
            Ok(()) => return Ok(true),
            Err(error) if error.is_unsettled() => return Err(error),
            Err(_) => current = parent,
        }
    }
    Ok(false)
}
