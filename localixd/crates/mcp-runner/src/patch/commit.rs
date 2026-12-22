//! Writes a checked patch file by file, in the order `order.rs` gives. A patch over several files
//! is not one write: when a step fails, or the connection drops, the answer names what was
//! changed before it, what was not, and any spare file that holds a text still wanted.

mod moved;
mod staged;

use std::collections::BTreeMap;
use std::fmt::Write as _;

use localixd_contracts::ext::files::{FILE_CONFLICT, FilesReadResult, FilesWriteResult};
use serde_json::json;

use super::FileState;
use super::order::{After, Change, Step, steps};
use crate::client::RpcCallError;
use crate::files::ensure_parent;
use crate::paths::shown;
use crate::pool::Target;
pub(super) use staged::spare_name;
use staged::{Made, Spare};

const DELETE: &str = "_ai.localix/files/delete";

struct Commit<'a> {
    target: &'a Target,
    files: &'a BTreeMap<String, FileState>,
    /// The paths written and deleted so far.
    done: Vec<&'a str>,
    /// The files set aside.
    spares: Vec<Spare<'a>>,
    /// Those of them whose place nothing took and that could not be put back.
    gone: Vec<&'a str>,
    /// The files a change was asked for and nobody knows whether it is made.
    doubt: Vec<&'a str>,
    /// What the step under way has made so far.
    made: Option<Made<'a>>,
    /// What else the answer says: a moved file that could not keep its access, a spare file of an
    /// earlier patch.
    notes: String,
}

/// Writes every touched file of `files`. The answer is what else is to be known: a spare file that
/// could not be removed, a moved file that could not keep its access.
///
/// # Errors
/// The first step that failed, its message saying what the patch had changed by then.
pub(super) async fn commit(
    target: &Target,
    files: &BTreeMap<String, FileState>,
) -> Result<String, RpcCallError> {
    let changes = files
        .iter()
        .filter(|(_, file)| file.touched)
        .map(|(path, file)| {
            let after = match &file.text {
                Some(_) => After::Text(file.from.as_deref()),
                None => After::Gone,
            };
            let existed = file.existed;
            (path.as_str(), Change { existed, after })
        })
        .collect();
    let steps = steps(&changes, target.paths());
    let mut commit = Commit {
        target,
        files,
        done: Vec::with_capacity(steps.len()),
        spares: Vec::new(),
        gone: Vec::new(),
        doubt: Vec::new(),
        made: None,
        notes: String::new(),
    };
    for step in &steps {
        if let Err(error) = commit.carry_out(*step).await {
            return Err(commit.half_way(error, *step, &steps).await);
        }
    }
    let spares = commit.clear_spares(true).await;
    Ok(commit.notes + &spares)
}

impl<'a> Commit<'a> {
    async fn carry_out(&mut self, step: Step<'a>) -> Result<(), RpcCallError> {
        let Some(file) = self.files.get(step.path()) else {
            return Ok(());
        };
        match step {
            Step::Write { path, over: None } => self.write(path, file).await?,
            Step::Write {
                path,
                over: Some(over),
            } => self.take_place(path, file, over).await?,
            Step::Delete(_) => {
                let hash = file.base_hash.as_deref();
                self.unchanged(&file.root, &file.name, hash).await?;
                let at = json!({ "root": file.root, "path": file.name });
                let deleted = self.call(DELETE, at).await;
                self.settled(deleted, &[step.path()])?;
            }
        }
        self.done.extend(step.paths());
        Ok(())
    }

    /// Writes a file its text, the folders above it made when they are missing.
    async fn write(&mut self, path: &'a str, file: &'a FileState) -> Result<(), RpcCallError> {
        let at = (&*file.root, &*file.name);
        let Err(error) = self.put(path, file, at).await else {
            return Ok(());
        };
        if error.disconnected
            || !error.is_missing()
            || !ensure_parent(self.target, &file.root).await?
        {
            return Err(error);
        }
        let again = self.put(path, file, at).await;
        again.map_err(|error| RpcCallError {
            message: format!(
                "{} (the folder `{}` was made for it)",
                error.message,
                shown(self.target.paths(), &file.root, self.target.base_dir())
            ),
            ..error
        })
    }

    /// Writes a file its text at `at` (a folder, and the names under it): a moved one over a copy
    /// that has its access, where there can be one.
    async fn put(
        &mut self,
        path: &'a str,
        file: &'a FileState,
        at: (&'a str, &str),
    ) -> Result<(), RpcCallError> {
        let copy = self.copy_moved(path, file, at).await?;
        let staged = self.made.as_ref().is_some_and(|made| made.staged);
        // The version it replaces: the copy's, none beside the file whose place it is to take.
        let replaces = copy.or((!staged).then_some(path));
        let base = replaces.and_then(|of| self.files.get(of)?.base_hash.as_deref());
        let params = json!({ "root": at.0, "path": at.1, "text": file.text, "base": base });
        let client = &self.target.client;
        let written = client.call_typed("_ai.localix/files/write", params).await;
        let written: FilesWriteResult = self.settled_at(written, path)?;
        self.made = self.made.take().filter(|_| staged).map(|made| Made {
            hash: Some(written.hash),
            ..made
        });
        self.note_access(path, file, copy);
        Ok(())
    }

    /// Deletes `name` in `root` if it is still the version `hash` names: a delete names no
    /// version, and is for good.
    async fn delete(&self, root: &str, name: &str, hash: Option<&str>) -> Result<(), RpcCallError> {
        self.unchanged(root, name, hash).await?;
        let at = json!({ "root": root, "path": name });
        self.call(DELETE, at).await
    }

    /// Refuses, as a write does, when `name` in `root` is not the version `hash` names.
    async fn unchanged(
        &self,
        root: &str,
        name: &str,
        hash: Option<&str>,
    ) -> Result<(), RpcCallError> {
        if self.hash(root, name).await?.as_deref() == hash {
            return Ok(());
        }
        Err(RpcCallError {
            code: Some(i64::from(FILE_CONFLICT)),
            message: "the file changed since the version given".to_owned(),
            disconnected: false,
        })
    }

    /// The version `name` in `root` is now.
    async fn hash(&self, root: &str, name: &str) -> Result<Option<String>, RpcCallError> {
        let at = json!({ "root": root, "path": name });
        let client = &self.target.client;
        let now: FilesReadResult = client.call_typed("_ai.localix/files/read", at).await?;
        Ok(now.hash)
    }

    async fn call(
        &self,
        method: &'static str,
        params: serde_json::Value,
    ) -> Result<(), RpcCallError> {
        self.target.client.call(method, params).await
    }

    /// The answer to a change of `files`, noting them as in doubt when nobody knows if it is made.
    fn settled<T>(
        &mut self,
        answer: Result<T, RpcCallError>,
        files: &[&'a str],
    ) -> Result<T, RpcCallError> {
        if answer.as_ref().is_err_and(RpcCallError::is_unsettled) {
            self.doubt.extend(files);
        }
        answer
    }

    /// The same for a change at the place `path` is made in: beside the file whose place it is to
    /// take, what is made there is in doubt and no file is.
    fn settled_at<T>(
        &mut self,
        answer: Result<T, RpcCallError>,
        path: &'a str,
    ) -> Result<T, RpcCallError> {
        let unsettled = answer.as_ref().is_err_and(RpcCallError::is_unsettled);
        match &mut self.made {
            Some(made) if made.staged => {
                made.sure &= !unsettled;
                answer
            }
            _ => self.settled(answer, &[path]),
        }
    }

    /// The failure of `failed`, one of `steps`, once what can be put back is: with what the patch
    /// has changed and what it has not.
    async fn half_way(
        &mut self,
        error: RpcCallError,
        failed: Step<'a>,
        steps: &[Step<'a>],
    ) -> RpcCallError {
        let mut said = format!("`{}`: ", self.shown(failed.path()));
        if conflicts(&error) {
            said.push_str("changed while applying the patch; re-read and retry");
        } else {
            said.push_str(&error.message);
        }
        for path in &self.doubt {
            let shown = self.shown(path);
            let _infallible = write!(said, "\nWhether `{shown}` was changed is not known.");
        }
        let made = self.clear_made().await;
        let spares = self.clear_spares(false).await;
        let mut changed = String::new();
        let mut left = String::new();
        for path in steps.iter().flat_map(|step| step.paths()) {
            let Some(file) = self.files.get(path).filter(|_| !self.doubt.contains(&path)) else {
                continue;
            };
            let gone = self.gone.contains(&path);
            let flag = match (&file.text, file.existed) {
                (None, _) => 'D',
                (Some(_), _) if gone => 'D',
                (Some(_), true) => 'M',
                (Some(_), false) => 'A',
            };
            let to = if gone || self.done.contains(&path) {
                &mut changed
            } else {
                &mut left
            };
            let _infallible = write!(to, "\n{flag} {}", file.shown);
        }
        if changed.is_empty() {
            said.push_str("\nNothing was changed before that.");
        } else {
            let _infallible = write!(said, "\nAlready changed:{changed}");
        }
        if !left.is_empty() {
            let _infallible = write!(said, "\nNot changed:{left}");
        }
        for more in [&made, &spares, &self.notes] {
            said.push_str(more);
        }
        RpcCallError {
            message: said,
            ..error
        }
    }

    fn shown<'p>(&self, path: &'p str) -> &'p str
    where
        'a: 'p,
    {
        self.files.get(path).map_or(path, |file| &file.shown)
    }
}

fn conflicts(error: &RpcCallError) -> bool {
    error.code == Some(i64::from(FILE_CONFLICT))
}
