//! File MCP tools (`read_file`, `write_file`, `edit_file`, `list_directory`) mapped onto
//! `_ai.localix/files/*`, preserving `localixd`'s folder grants (`access.toml`) and optimistic
//! CAS writes (`FILE_CONFLICT`).

use std::fmt::Write as _;

use localixd_contracts::ext::files::{
    FILE_CONFLICT, FileKind, FilesListResult, FilesReadResult, FilesWriteResult,
};
use localixd_contracts::wire::Open;
use localixd_mcp::ToolResult;
use localixd_mcp::text::{apply_edit, format_lines, resolve_path, split_parent};
use serde_json::json;

use super::client::RpcCallError;
use super::pool::Target;

/// Maximum directory entries printed to the model.
const MAX_LIST_SHOW: usize = 2000;

pub(crate) async fn read(
    target: &Target,
    raw_path: &str,
    offset: u64,
    limit: u64,
) -> Result<ToolResult, RpcCallError> {
    let (root, name) = match resolve_entry(target, raw_path) {
        Ok(pair) => pair,
        Err(why) => return Ok(ToolResult::error(why)),
    };
    let answer: FilesReadResult = target
        .client
        .call_typed(
            "_ai.localix/files/read",
            json!({ "root": root, "path": name }),
        )
        .await?;
    if answer.binary {
        return Ok(ToolResult::error(format!(
            "`{raw_path}` is not UTF-8 text (binary file, {} bytes)",
            u64::from(answer.size)
        )));
    }
    if answer.too_large {
        return Ok(ToolResult::error(format!(
            "`{raw_path}` is too large to read whole ({} bytes); use `shell` to inspect parts of it",
            u64::from(answer.size)
        )));
    }
    let Some(text) = answer.text else {
        return Ok(ToolResult::error(format!(
            "`{raw_path}` returned no text content"
        )));
    };
    Ok(ToolResult::text(format_lines(&text, offset, limit)))
}

pub(crate) async fn write(
    target: &Target,
    raw_path: &str,
    content: &str,
) -> Result<ToolResult, RpcCallError> {
    let (root, name) = match resolve_entry(target, raw_path) {
        Ok(pair) => pair,
        Err(why) => return Ok(ToolResult::error(why)),
    };
    let existing = target
        .client
        .call_typed::<FilesReadResult>(
            "_ai.localix/files/read",
            json!({ "root": root, "path": name }),
        )
        .await;
    let base = match existing {
        Ok(read) => read.hash,
        Err(error) if error.disconnected => return Err(error),
        Err(_) => None,
    };
    let write_params = || {
        json!({
            "root": root,
            "path": name,
            "text": content,
            "base": base,
        })
    };
    let result = target
        .client
        .call_typed::<FilesWriteResult>("_ai.localix/files/write", write_params())
        .await;
    let written = match result {
        Ok(written) => written,
        Err(error) if error.disconnected => return Err(error),
        Err(first_err) if base.is_none() => {
            if ensure_parent(target, &root).await?.is_ok() {
                target
                    .client
                    .call_typed::<FilesWriteResult>("_ai.localix/files/write", write_params())
                    .await?
            } else {
                return Ok(ToolResult::error(first_err.message));
            }
        }
        Err(error) => return Ok(ToolResult::error(error.message)),
    };
    Ok(ToolResult::text(format!(
        "wrote {} bytes to {root}/{name}",
        i64::from(written.size)
    )))
}

pub(crate) async fn edit(
    target: &Target,
    raw_path: &str,
    old_text: &str,
    new_text: &str,
    replace_all: bool,
) -> Result<ToolResult, RpcCallError> {
    let (root, name) = match resolve_entry(target, raw_path) {
        Ok(pair) => pair,
        Err(why) => return Ok(ToolResult::error(why)),
    };
    let read: FilesReadResult = target
        .client
        .call_typed(
            "_ai.localix/files/read",
            json!({ "root": root, "path": name }),
        )
        .await?;
    if read.binary || read.too_large {
        return Ok(ToolResult::error(format!(
            "`{raw_path}` cannot be edited as UTF-8 text"
        )));
    }
    let Some(current) = read.text else {
        return Ok(ToolResult::error(format!(
            "`{raw_path}` has no text content"
        )));
    };
    let (updated, count) = match apply_edit(&current, old_text, new_text, replace_all) {
        Ok(done) => done,
        Err(why) => return Ok(ToolResult::error(why)),
    };
    let written = target
        .client
        .call_typed::<FilesWriteResult>(
            "_ai.localix/files/write",
            json!({
                "root": root,
                "path": name,
                "text": updated,
                "base": read.hash,
            }),
        )
        .await;
    match written {
        Ok(done) => Ok(ToolResult::text(format!(
            "replaced {count} occurrence(s) in {root}/{name} ({} bytes)",
            i64::from(done.size)
        ))),
        Err(error) if error.code == Some(i64::from(FILE_CONFLICT)) => Ok(ToolResult::error(
            "the file changed since it was read: call `read_file` again and retry `edit_file`",
        )),
        Err(error) => Err(error),
    }
}

pub(crate) async fn list(target: &Target, raw_path: &str) -> Result<ToolResult, RpcCallError> {
    let abs = match resolve_path(raw_path, target.info.home.as_deref()) {
        Ok(path) => path,
        Err(why) => return Ok(ToolResult::error(why)),
    };
    let answer: FilesListResult = target
        .client
        .call_typed("_ai.localix/files/list", json!({ "root": abs, "path": "" }))
        .await?;
    if answer.entries.is_empty() {
        return Ok(ToolResult::text("(empty directory)"));
    }
    let mut out = String::new();
    for entry in answer.entries.iter().take(MAX_LIST_SHOW) {
        match &entry.kind {
            Open::Known(FileKind::Dir) => {
                let _infallible = writeln!(out, "{}/", entry.name);
            }
            Open::Known(FileKind::File) => {
                let size = entry.size.map_or(0, u64::from);
                let _infallible = writeln!(out, "{}  {size}", entry.name);
            }
            Open::Known(FileKind::Link) => {
                let suffix = match &entry.target {
                    Some(Open::Known(FileKind::Dir)) => " -> (dir)",
                    Some(Open::Known(FileKind::File)) => " -> (file)",
                    Some(Open::Known(FileKind::Link | FileKind::Other) | Open::Unknown(_))
                    | None => " -> (link)",
                };
                let _infallible = writeln!(out, "{}{suffix}", entry.name);
            }
            Open::Known(FileKind::Other) | Open::Unknown(_) => {
                let _infallible = writeln!(out, "{}", entry.name);
            }
        }
    }
    let cut = answer.entries.len().saturating_sub(MAX_LIST_SHOW);
    if answer.truncated || cut > 0 {
        let extra = answer
            .more
            .map_or(0, u64::from)
            .saturating_add(u64::try_from(cut).unwrap_or(u64::MAX));
        let _infallible = write!(out, "[... {extra} more entries omitted ...]");
    } else if out.ends_with('\n') {
        let _popped = out.pop();
    }
    Ok(ToolResult::text(out))
}

fn resolve_entry(target: &Target, raw_path: &str) -> Result<(String, String), String> {
    let abs = resolve_path(raw_path, target.info.home.as_deref())?;
    split_parent(&abs).ok_or_else(|| format!("`{raw_path}` is a root directory, not a file"))
}

/// Walks up from `dir` to find an existing ancestor folder and creates the missing suffix with
/// `_ai.localix/files/mkdir`.
async fn ensure_parent(target: &Target, dir: &str) -> Result<Result<(), ()>, RpcCallError> {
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
