//! Two-phase `apply_patch` executor over `_ai.localix/files/*`: validates and computes every
//! hunk in memory before writing anything, then writes (`commit.rs`) in an order that keeps every
//! moved text in at least one place (`order.rs`), preserves CAS optimistic locking (`base` hash)
//! and `access.toml` grants, and reports `A`/`M`/`D` summary lines.

mod commit;
mod order;
#[cfg(test)]
mod tests;

use std::collections::BTreeMap;
use std::fmt::Write as _;

use localixd_contracts::ext::files::FilesReadResult;
use localixd_mcp::ToolResult;
use localixd_mcp::patch::{Hunk, apply_update, parse};
use serde_json::json;

use crate::client::RpcCallError;
use crate::files::resolve_entry;
use crate::patches::Patches;
use crate::paths;
use crate::pool::Target;

struct FileState {
    root: String,
    name: String,
    shown: String,
    base_hash: Option<String>,
    /// The text it is to have; none when it is to be gone.
    text: Option<String>,
    /// The path whose file `text` was made from; none when it is the patch's own.
    from: Option<String>,
    existed: bool,
    touched: bool,
}

pub(crate) async fn apply(
    target: &Target,
    patches: &Patches,
    raw_patch: &str,
) -> Result<ToolResult, RpcCallError> {
    let mut states: BTreeMap<String, FileState> = BTreeMap::new();
    let mut summary: Vec<(char, String)> = Vec::new();
    for hunk in parse(raw_patch)? {
        stage_hunk(target, &mut states, &mut summary, hunk).await?;
    }
    // Nothing is changed before this; from here on it goes to its end.
    let on = target.clone();
    let written = patches.finish(async move { commit::commit(&on, &states).await });
    let note = written.await.unwrap_or_else(|| {
        Err("the patch stopped half way: what it changed is not known"
            .to_owned()
            .into())
    })?;
    let mut out = String::from("Success. Updated the following files:");
    for (flag, path) in summary {
        let _infallible = write!(out, "\n{flag} {path}");
    }
    out.push_str(&note);
    Ok(ToolResult::text(out))
}

async fn load_state<'a>(
    target: &Target,
    states: &'a mut BTreeMap<String, FileState>,
    raw_path: &str,
) -> Result<&'a mut FileState, RpcCallError> {
    let (root, name, abs) = resolve_entry(target, raw_path)?;
    if !states.contains_key(&abs) {
        let shown = paths::shown(target.paths(), &abs, target.base_dir());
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
                    return Err(format!("`{shown}` cannot be patched as UTF-8 text").into());
                }
                FileState {
                    root,
                    name,
                    shown,
                    base_hash: read.hash,
                    text: read.text,
                    from: Some(abs.clone()),
                    existed: true,
                    touched: false,
                }
            }
            Err(error) if !error.disconnected && error.is_missing() => FileState {
                root,
                name,
                shown,
                base_hash: None,
                text: None,
                from: None,
                existed: false,
                touched: false,
            },
            Err(error) => return Err(error),
        };
        states.insert(abs.clone(), state);
    }
    states
        .get_mut(&abs)
        .ok_or_else(|| format!("failed to track state for `{raw_path}`").into())
}

/// The refusal of a hunk about a file that is not there. A patch stopped with its computer in the
/// moment one file takes another's place leaves none there, and the one before beside it.
async fn absent(target: &Target, state: &FileState) -> RpcCallError {
    let mut said = format!("`{}` does not exist", state.shown);
    let spare = commit::spare_name(&state.name, 1);
    let at = json!({ "root": state.root, "path": spare });
    let read = target.client.call("_ai.localix/files/read", at).await;
    if !state.existed && read.is_ok() {
        let _infallible = write!(
            said,
            "; `{spare}` beside it may be the file as it was before a patch that was stopped"
        );
    }
    said.into()
}

async fn stage_hunk(
    target: &Target,
    states: &mut BTreeMap<String, FileState>,
    summary: &mut Vec<(char, String)>,
    hunk: Hunk,
) -> Result<(), RpcCallError> {
    match hunk {
        Hunk::Add { path, content } => {
            let state = load_state(target, states, &path).await?;
            if state.text.is_some() {
                return Err(format!(
                    "`{}` already exists; use `*** Update File:` to modify it",
                    state.shown
                )
                .into());
            }
            state.text = Some(content);
            state.from = None;
            state.touched = true;
            summary.push(('A', state.shown.clone()));
        }
        Hunk::Delete { path } => {
            let state = load_state(target, states, &path).await?;
            if state.text.is_none() {
                return Err(absent(target, state).await);
            }
            state.text = None;
            state.touched = true;
            summary.push(('D', state.shown.clone()));
        }
        Hunk::Update { path, to, chunks } => {
            let (updated, from, src_shown) = {
                let state = load_state(target, states, &path).await?;
                let Some(current) = state.text.as_deref() else {
                    return Err(absent(target, state).await);
                };
                let next = apply_update(current, &chunks, &state.shown)?;
                let shown = state.shown.clone();
                state.text = to.is_none().then(|| next.clone());
                state.touched = true;
                (next, state.from.clone(), shown)
            };
            if let Some(dest) = to {
                let dest_state = load_state(target, states, &dest).await?;
                if dest_state.text.is_some() {
                    return Err(
                        format!("move destination `{}` already exists", dest_state.shown).into(),
                    );
                }
                dest_state.text = Some(updated);
                dest_state.from = from;
                dest_state.touched = true;
                summary.push(('D', src_shown));
                summary.push(('A', dest_state.shown.clone()));
            } else {
                summary.push(('M', src_shown));
            }
        }
    }
    Ok(())
}
