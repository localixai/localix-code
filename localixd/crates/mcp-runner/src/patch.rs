//! Two-phase `apply_patch` executor over `_ai.localix/files/*`: validates and computes every
//! hunk in memory before writing anything, preserves CAS optimistic locking (`base` hash) and
//! `access.toml` grants, and reports `A`/`M`/`D` summary lines.

use std::collections::BTreeMap;
use std::fmt::Write as _;

use localixd_contracts::ext::files::{FILE_CONFLICT, FilesReadResult, FilesWriteResult};
use localixd_mcp::ToolResult;
use localixd_mcp::patch::{Hunk, apply_update, parse};
use localixd_mcp::text::shown_path;
use serde_json::json;

use crate::client::RpcCallError;
use crate::files::{ensure_parent, resolve_entry};
use crate::pool::Target;

struct FileState {
    root: String,
    name: String,
    shown: String,
    base_hash: Option<String>,
    text: Option<String>,
    existed: bool,
    touched: bool,
}

pub(crate) async fn apply(target: &Target, raw_patch: &str) -> Result<ToolResult, RpcCallError> {
    let hunks = match parse(raw_patch) {
        Ok(hunks) => hunks,
        Err(why) => return Ok(ToolResult::error(why)),
    };
    let mut states: BTreeMap<String, FileState> = BTreeMap::new();
    let mut summary: Vec<(char, String)> = Vec::new();
    for hunk in hunks {
        if let Err(why) = stage_hunk(target, &mut states, &mut summary, hunk).await? {
            return Ok(ToolResult::error(why));
        }
    }
    for state in states.values() {
        if !state.touched {
            continue;
        }
        if let Err(why) = commit_state(target, state).await? {
            return Ok(ToolResult::error(why));
        }
    }
    let mut out = String::from("Success. Updated the following files:");
    for (flag, path) in summary {
        let _infallible = write!(out, "\n{flag} {path}");
    }
    Ok(ToolResult::text(out))
}

async fn load_state<'a>(
    target: &Target,
    states: &'a mut BTreeMap<String, FileState>,
    raw_path: &str,
) -> Result<Result<&'a mut FileState, String>, RpcCallError> {
    let (root, name, abs) = match resolve_entry(target, raw_path) {
        Ok(triple) => triple,
        Err(why) => return Ok(Err(why)),
    };
    if !states.contains_key(&abs) {
        let shown = shown_path(&abs, target.base_dir());
        let fetched = target
            .client
            .call_typed::<FilesReadResult>(
                "_ai.localix/files/read",
                json!({ "root": root, "path": name }),
            )
            .await;
        let state = match fetched {
            Ok(read) => {
                if read.binary || read.too_large {
                    return Ok(Err(format!("`{shown}` cannot be patched as UTF-8 text")));
                }
                FileState {
                    root,
                    name,
                    shown,
                    base_hash: read.hash,
                    text: read.text,
                    existed: true,
                    touched: false,
                }
            }
            Err(error) if error.disconnected => return Err(error),
            Err(error) if is_missing(&error.message) => FileState {
                root,
                name,
                shown,
                base_hash: None,
                text: None,
                existed: false,
                touched: false,
            },
            Err(error) => return Ok(Err(error.message)),
        };
        states.insert(abs.clone(), state);
    }
    match states.get_mut(&abs) {
        Some(state) => Ok(Ok(state)),
        None => Ok(Err(format!("failed to track state for `{raw_path}`"))),
    }
}

async fn stage_hunk(
    target: &Target,
    states: &mut BTreeMap<String, FileState>,
    summary: &mut Vec<(char, String)>,
    hunk: Hunk,
) -> Result<Result<(), String>, RpcCallError> {
    match hunk {
        Hunk::Add { path, content } => {
            let state = match load_state(target, states, &path).await? {
                Ok(state) => state,
                Err(why) => return Ok(Err(why)),
            };
            if state.text.is_some() {
                return Ok(Err(format!(
                    "`{}` already exists; use `*** Update File:` to modify it",
                    state.shown
                )));
            }
            state.text = Some(content);
            state.touched = true;
            summary.push(('A', state.shown.clone()));
            Ok(Ok(()))
        }
        Hunk::Delete { path } => {
            let state = match load_state(target, states, &path).await? {
                Ok(state) => state,
                Err(why) => return Ok(Err(why)),
            };
            if state.text.is_none() {
                return Ok(Err(format!("`{}` does not exist", state.shown)));
            }
            state.text = None;
            state.touched = true;
            summary.push(('D', state.shown.clone()));
            Ok(Ok(()))
        }
        Hunk::Update { path, to, chunks } => {
            let (updated, src_shown) = {
                let state = match load_state(target, states, &path).await? {
                    Ok(state) => state,
                    Err(why) => return Ok(Err(why)),
                };
                let Some(current) = state.text.as_deref() else {
                    return Ok(Err(format!("`{}` does not exist", state.shown)));
                };
                let next = match apply_update(current, &chunks, &state.shown) {
                    Ok(text) => text,
                    Err(why) => return Ok(Err(why)),
                };
                let shown = state.shown.clone();
                if to.is_none() {
                    state.text = Some(next.clone());
                    state.touched = true;
                } else {
                    state.text = None;
                    state.touched = true;
                }
                (next, shown)
            };
            if let Some(dest) = to {
                let dest_state = match load_state(target, states, &dest).await? {
                    Ok(state) => state,
                    Err(why) => return Ok(Err(why)),
                };
                if dest_state.text.is_some() {
                    return Ok(Err(format!(
                        "move destination `{}` already exists",
                        dest_state.shown
                    )));
                }
                dest_state.text = Some(updated);
                dest_state.touched = true;
                summary.push(('D', src_shown));
                summary.push(('A', dest_state.shown.clone()));
            } else {
                summary.push(('M', src_shown));
            }
            Ok(Ok(()))
        }
    }
}

async fn commit_state(
    target: &Target,
    state: &FileState,
) -> Result<Result<(), String>, RpcCallError> {
    match &state.text {
        Some(content) => {
            let write_params = || {
                json!({
                    "root": state.root,
                    "path": state.name,
                    "text": content,
                    "base": state.base_hash,
                })
            };
            let first = target
                .client
                .call_typed::<FilesWriteResult>("_ai.localix/files/write", write_params())
                .await;
            match first {
                Ok(_) => Ok(Ok(())),
                Err(error) if error.disconnected => Err(error),
                Err(error) if error.code == Some(i64::from(FILE_CONFLICT)) => Ok(Err(format!(
                    "`{}` changed while applying the patch; re-read and retry",
                    state.shown
                ))),
                Err(first_err) if state.base_hash.is_none() => {
                    if ensure_parent(target, &state.root).await?.is_ok() {
                        target
                            .client
                            .call_typed::<FilesWriteResult>(
                                "_ai.localix/files/write",
                                write_params(),
                            )
                            .await?;
                        Ok(Ok(()))
                    } else {
                        Ok(Err(first_err.message))
                    }
                }
                Err(error) => Ok(Err(error.message)),
            }
        }
        None if state.existed => {
            let res = target
                .client
                .call(
                    "_ai.localix/files/delete",
                    json!({ "root": state.root, "path": state.name }),
                )
                .await;
            match res {
                Ok(_) => Ok(Ok(())),
                Err(error) if error.disconnected => Err(error),
                Err(error) => Ok(Err(error.message)),
            }
        }
        None => Ok(Ok(())),
    }
}

fn is_missing(message: &str) -> bool {
    let lower = message.to_ascii_lowercase();
    lower.contains("not found")
        || lower.contains("no such file")
        || lower.contains("no such folder")
}
