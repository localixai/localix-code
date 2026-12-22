//! A moved file keeps who may read it and run it. `files/write` makes a new file with the
//! ordinary access, so a script written to a new place would run no more, and a private file would
//! be everyone's to read: the file is copied there first, which keeps its access, and its new text
//! is written over the copy.

use std::fmt::Write as _;

use localixd_contracts::access::{ACCESS_REFUSED, PathFlavor};
use serde_json::json;

use super::staged::Made;
use super::{Commit, FileState, RpcCallError};
use crate::paths::{join, together};

impl<'a> Commit<'a> {
    /// Copies to `at` (a folder, and the names under it) the file the text of `to` came from, from
    /// where that file is now. Where this device may see no folder that holds both, the file whose
    /// place `to` takes is copied, so that its access stays. The file copied, whose version the text
    /// then replaces; none where the text is written as a new file. Any other failure to copy is the
    /// patch's: the text would be written for everyone to read.
    pub(super) async fn copy_moved(
        &mut self,
        to: &'a str,
        file: &'a FileState,
        at: (&'a str, &str),
    ) -> Result<Option<&'a str>, RpcCallError> {
        let paths = self.target.paths();
        let Some(from) = self.moved_from(to, file) else {
            return Ok(None);
        };
        let new = join(paths, at.0, at.1);
        for of in [Some(from), file.existed.then_some(to)]
            .into_iter()
            .flatten()
        {
            let Some((folder, name)) = self.place(of) else {
                continue;
            };
            let old = join(paths, folder, name);
            let Some((root, [below, name])) = together(paths, &old, &new) else {
                continue;
            };
            let params = json!({ "root": root, "from": below, "to": name });
            let copied = self.call("_ai.localix/files/copy", params).await;
            match self.settled_at(copied, to) {
                Ok(()) => {
                    let staged = self.made.as_ref().is_some_and(|made| made.staged);
                    self.made = Some(Made {
                        path: to,
                        root: at.0,
                        name: at.1.to_owned(),
                        of: Some(of),
                        hash: None,
                        staged,
                        sure: true,
                    });
                    return Ok(Some(of));
                }
                Err(error) if error.code == Some(i64::from(ACCESS_REFUSED)) => {}
                // Someone made a file there: the write says so.
                Err(error) if error.is_taken() => return Ok(None),
                Err(error) => return Err(error),
            }
        }
        Ok(None)
    }

    /// Notes that `to`, written over a copy of the file `copied` or of none, does not have the
    /// access of the file it was moved from.
    pub(super) fn note_access(&mut self, to: &'a str, file: &'a FileState, copied: Option<&str>) {
        let from = self.moved_from(to, file);
        let Some(from) = from.filter(|from| copied != Some(*from)) else {
            return;
        };
        let (from, to) = (self.shown(from), &file.shown);
        let _infallible = write!(
            self.notes,
            "\n`{to}` could not be given the access `{from}` had (who may read it and run it): \
             check it."
        );
    }

    /// The file whose access `to` is to have: the one it is moved from. Windows has no such access:
    /// what may be run there goes by the file's name.
    fn moved_from(&self, to: &str, file: &'a FileState) -> Option<&'a str> {
        let from = file.from.as_deref().filter(|from| *from != to)?;
        (self.target.paths() != PathFlavor::Windows).then_some(from)
    }

    /// The folder the file `of` is in, and the name it has there now.
    pub(super) fn place(&self, of: &str) -> Option<(&'a str, &str)> {
        let file = self.files.get(of)?;
        let name = self.spare(of).map_or(&*file.name, |spare| &*spare.name);
        Some((&*file.root, name))
    }
}
