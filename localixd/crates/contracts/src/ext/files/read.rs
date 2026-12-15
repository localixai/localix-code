//! `_ai.localix/files/read`: one file's text, size, time and hash, its bytes when asked, or a
//! slice of its bytes (`offset`, `length`) so a file of any size is read a slice at a time.

use serde::{Deserialize, Serialize};

use super::{EntryPath, FILE_READ_BYTES, Root};
use crate::wire::{Base64, Count, Meta, NonNegative, present};

/// How many bytes one slice of a file holds at most: 1 to [`FILE_READ_BYTES`].
pub type ReadLength = crate::wire::Whole<1, FILE_READ_BYTES>;

/// `_ai.localix/files/read`'s params: one file of a root, and whether its bytes are wanted too.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct FilesReadParams {
    /// The folder.
    pub root: Root,
    /// The file.
    pub path: EntryPath,
    /// Send the file's bytes too (`data`), whatever they are, when it is no larger than
    /// [`FILE_READ_BYTES`]: an image a chat attaches. Not said: no bytes.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub bytes: Option<bool>,
    /// Read a slice of the file's bytes from here instead of the whole file (with `bytes` only):
    /// a file of any size is read a slice at a time. Past its end, no bytes.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub offset: Option<Count>,
    /// How many bytes the slice holds at most (with `bytes` only); absent, [`FILE_READ_BYTES`].
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub length: Option<ReadLength>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/files/read`'s result: text when it is text, nothing when binary or too large.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct FilesReadResult {
    /// Bytes.
    pub size: Count,
    /// Last modified, in milliseconds since the epoch.
    pub modified: NonNegative,
    /// SHA-256 of the whole file, hex: what a write names as the version it replaces. Absent for
    /// a slice (`offset` or `length`), which reads only the slice: `size` and `modified` tell
    /// that the file changed between slices.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub hash: Option<String>,
    /// Present when the file is UTF-8 text no larger than [`FILE_READ_BYTES`].
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub text: Option<String>,
    /// It is not text.
    pub binary: bool,
    /// Larger than the read's limit: no text is sent.
    pub too_large: bool,
    /// The file's bytes, when the read asked for them and it is no larger than
    /// [`FILE_READ_BYTES`]; for a slice, the slice's (empty past the end).
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub data: Option<Base64>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

crate::wire::objects!(FilesReadParams, FilesReadResult);
