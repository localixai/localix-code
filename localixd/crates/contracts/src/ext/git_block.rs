//! One change block of a file's diff staged, unstaged or reverted alone: a run of changed lines
//! named by where it starts on each side and by its lines, so the daemon applies it only while
//! the diff still has exactly that run there.

use serde::{Deserialize, Serialize};

use crate::ext::files::{EntryPath, Root};
use crate::wire::{Count, Meta, Variant, present};

/// What is done with a block.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum GitBlockAction {
    /// A block of the work tree's changes into the index.
    Stage,
    /// A block of what is staged out of the index.
    Unstage,
    /// A block of the work tree's changes thrown away.
    Revert,
}

impl Variant for GitBlockAction {}

/// A run of changed lines, as a zero-context hunk writes it: where each side starts and how
/// many lines it has (a side with none starts after the line before the run), and the lines,
/// `-` removed and `+` added, in the diff's order.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct GitBlock {
    /// The first line on the old side.
    pub old_start: Count,
    /// The lines on the old side.
    pub old_lines: Count,
    /// The first line on the new side.
    pub new_start: Count,
    /// The lines on the new side.
    pub new_lines: Count,
    /// The lines, each with its `-` or `+`.
    pub lines: Vec<String>,
}

/// `_ai.localix/git/apply`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitApplyParams {
    /// The folder.
    pub root: Root,
    /// The file.
    pub path: EntryPath,
    /// Where a staged rename came from, for `unstage`.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub from: Option<EntryPath>,
    /// What to do: `stage` and `revert` take a block of the work tree's diff, `unstage` one of
    /// the staged diff.
    pub action: GitBlockAction,
    /// The block.
    pub block: GitBlock,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

crate::wire::objects!(GitBlock, GitApplyParams);
