//! A project's files as localixd keeps them (`_ai.localix/files/*`), the same calls every
//! client makes: a folder's entries listed, a file read and written whole (a write names the
//! version it replaces, so another hand's change is never written over), an empty file or a
//! folder made, an entry renamed or moved, one sent to the person's trash. Where a path may go
//! (inside the root, never over what is there, a link never followed out) is the daemon's to
//! decide; the window says only what the person asked, and tells them what came back.

use std::collections::BTreeMap;

use super::Client;
use super::wire::Refused;
use super::wire::types::{
    FilesDeleteParams, FilesListParams, FilesListResult, FilesMkdirParams, FilesReadParams,
    FilesReadResult, FilesRenameParams, FilesWriteParams, FilesWriteParamsTypeObject,
    FilesWriteResult,
};

const MKDIR: &str = "_ai.localix/files/mkdir";
const WRITE: &str = "_ai.localix/files/write";
const RENAME: &str = "_ai.localix/files/rename";
const DELETE: &str = "_ai.localix/files/delete";
const LIST: &str = "_ai.localix/files/list";
const READ: &str = "_ai.localix/files/read";

/// localixd's code for an entry that is not there.
const MISSING: i64 = -32002;
/// localixd's code for a write whose file changed since, or was made meanwhile.
const CONFLICT: i64 = -32010;

/// Why localixd did nothing to an entry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FileRefused {
    /// What was named is not there, or the folder it goes into is not one.
    Gone,
    /// Something is there already under the name it would take.
    Taken,
    /// It would leave the project's folder (a folder into itself, a link out).
    Outside,
    /// A file was named, and a folder is there.
    NotAFile,
    /// The daemon or the system would not: their words.
    Failed(String),
}

impl From<Refused> for FileRefused {
    fn from(refused: Refused) -> Self {
        match (refused.code, refused.reason.as_deref()) {
            (Some(MISSING), _) | (_, Some("missing" | "not-a-folder")) => Self::Gone,
            (Some(CONFLICT), _) | (_, Some("exists" | "not-empty")) => Self::Taken,
            (_, Some("outside")) => Self::Outside,
            (_, Some("not-a-file")) => Self::NotAFile,
            _ => Self::Failed(refused.message),
        }
    }
}

impl Client {
    /// The entries of folder `path` of `root` (`""` the root itself), folders first.
    ///
    /// # Errors
    /// [`FileRefused::Gone`] when it is no folder there.
    pub fn list(&self, root: &str, path: &str) -> Result<FilesListResult, FileRefused> {
        let params = FilesListParams {
            root: root.to_owned(),
            meta: None,
            path: Some(path.to_owned()),
            extra: BTreeMap::new(),
        };
        self.file_answer(LIST, &params)
    }

    /// The file at `path` of `root`: its hash and size always, its text when it is text and
    /// small enough.
    ///
    /// # Errors
    /// [`FileRefused::Gone`] when it is no file there.
    pub fn read(&self, root: &str, path: &str) -> Result<FilesReadResult, FileRefused> {
        let params = FilesReadParams {
            root: root.to_owned(),
            meta: None,
            path: path.to_owned(),
            bytes: None,
            extra: BTreeMap::new(),
        };
        self.file_answer(READ, &params)
    }

    /// `text` written as the whole of the file at `path` of `root`, in place of the version
    /// whose hash is `base` (none: a file that must not be there yet); the hash written.
    ///
    /// # Errors
    /// [`FileRefused::Taken`] when the file is not the version `base` names any more (another
    /// hand wrote it, made it or took it away).
    pub fn write(
        &self,
        root: &str,
        path: &str,
        text: &str,
        base: Option<&str>,
    ) -> Result<String, FileRefused> {
        let params = FilesWriteParams::Object(FilesWriteParamsTypeObject {
            root: root.to_owned(),
            meta: None,
            path: path.to_owned(),
            text: text.to_owned(),
            data: None,
            base: base.map(str::to_owned),
            extra: BTreeMap::new(),
        });
        let written: FilesWriteResult = self.file_answer(WRITE, &params)?;
        Ok(written.hash)
    }

    /// An empty file made at `path` of the folder `root`; refused when anything is there.
    pub fn make_file(&self, root: &str, path: &str) -> Result<(), FileRefused> {
        self.write(root, path, "", None).map(drop)
    }

    /// A folder made at `path` of the folder `root`; refused when anything is there.
    pub fn make_folder(&self, root: &str, path: &str) -> Result<(), FileRefused> {
        let params = FilesMkdirParams {
            root: root.to_owned(),
            meta: None,
            path: path.to_owned(),
            extra: BTreeMap::new(),
        };
        self.file_call(MKDIR, &params)
    }

    /// The entry at `from` of `root` moved to `to`, never over what is there; a link moves as
    /// itself.
    pub fn move_entry(&self, root: &str, from: &str, to: &str) -> Result<(), FileRefused> {
        let params = FilesRenameParams {
            root: root.to_owned(),
            meta: None,
            from: from.to_owned(),
            to: to.to_owned(),
            extra: BTreeMap::new(),
        };
        self.file_call(RENAME, &params)
    }

    /// The entry at `path` of `root`, a folder whole, moved to the person's trash, where they
    /// can put it back.
    pub fn trash_entry(&self, root: &str, path: &str) -> Result<(), FileRefused> {
        let params = FilesDeleteParams {
            root: root.to_owned(),
            meta: None,
            path: path.to_owned(),
            recursive: None,
            trash: Some(true),
            extra: BTreeMap::new(),
        };
        self.file_call(DELETE, &params)
    }

    fn file_call(&self, method: &str, params: &impl serde::Serialize) -> Result<(), FileRefused> {
        (self.refusable(method, params, super::client::ANSWER_MOST))
            .map(drop)
            .map_err(FileRefused::from)
    }

    fn file_answer<T: serde::de::DeserializeOwned>(
        &self,
        method: &str,
        params: &impl serde::Serialize,
    ) -> Result<T, FileRefused> {
        let said = self.refusable(method, params, super::client::ANSWER_MOST)?;
        serde_json::from_value(said)
            .map_err(|why| FileRefused::Failed(format!("localixd's answer does not read: {why}")))
    }
}

#[cfg(test)]
#[path = "files_tests.rs"]
mod tests;
