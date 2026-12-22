//! A file that takes the place of another is made whole beside it first (`<name>.after-patch`):
//! what can fail, a full disk or a file that may not be read, fails while the old one is where it
//! was. Then the old one is moved to `<name>.before-patch` and the new one into its place, for no
//! call puts a file with its own access over another. Between those two calls the place is empty
//! and both files are beside it, so a process or a connection that ends right there leaves it so:
//! the answer says it, or the next patch about that file. The spare is the old file itself, so
//! nobody who could not read the file can read the spare; it is deleted once the patch is done or
//! its text is where the patch takes it.

use std::fmt::Write as _;

use serde_json::json;

use super::{Commit, DELETE, FileState, RpcCallError};
use crate::paths::{join, names_under, shown};

/// How many names a file beside another is tried under (`a.txt.before-patch`,
/// `a.txt.before-patch-2`, …).
const SPARE_NAMES: usize = 9;

const RENAME: &str = "_ai.localix/files/rename";

/// The name a file called `name` is set aside under, the `tried`th one, from 1.
pub(in crate::patch) fn spare_name(name: &str, tried: usize) -> String {
    beside(name, "before-patch", tried)
}

fn beside(name: &str, ending: &str, tried: usize) -> String {
    match tried {
        0 | 1 => format!("{name}.{ending}"),
        more => format!("{name}.{ending}-{more}"),
    }
}

/// What a step has made and not brought to its end.
pub(super) struct Made<'a> {
    /// The file it is to be.
    pub(super) path: &'a str,
    /// Where it is: a folder, and the names under it.
    pub(super) root: &'a str,
    pub(super) name: String,
    /// The file it is a copy of, until its text is written over it; none when it is no copy.
    pub(super) of: Option<&'a str>,
    /// The version with its text, once that is written.
    pub(super) hash: Option<String>,
    /// Whether it is made beside the file whose place it is to take.
    pub(super) staged: bool,
    /// False when nobody knows whether the last change of it is made.
    pub(super) sure: bool,
}

/// The file `of`, set aside.
pub(super) struct Spare<'a> {
    of: &'a str,
    pub(super) name: String,
    /// False when nobody knows whether the computer moved the file.
    sure: bool,
}

impl<'a> Commit<'a> {
    /// The spare that holds the file `of`, once it is set aside.
    pub(super) fn spare(&self, of: &str) -> Option<&Spare<'a>> {
        self.spares.iter().find(|spare| spare.of == of)
    }

    /// Writes the file `path` in place of the file `over`: the same path, or the file that stands
    /// where a folder above `path` is to be, whose place that folder then takes.
    pub(super) async fn take_place(
        &mut self,
        path: &'a str,
        file: &'a FileState,
        over: &'a str,
    ) -> Result<(), RpcCallError> {
        let Some(old) = self.files.get(over) else {
            return Ok(());
        };
        let hash = old.base_hash.as_deref();
        self.unchanged(&old.root, &old.name, hash).await?;
        let paths = self.target.paths();
        let top = self.free_name(old, "after-patch").await?;
        let below = names_under(paths, path, over).unwrap_or_default();
        let name = [std::slice::from_ref(&top), &below].concat().join("/");
        self.made = Some(Made {
            path,
            root: &old.root,
            name: name.clone(),
            of: None,
            hash: None,
            staged: true,
            sure: true,
        });
        if let Some((folder, _)) = name.rsplit_once('/') {
            let folders = json!({ "root": old.root, "path": folder });
            let folders = self.call("_ai.localix/files/mkdir", folders).await;
            self.settled_at(folders, path)?;
        }
        self.put(path, file, (&old.root, &name)).await?;
        self.unchanged(&old.root, &old.name, hash).await?;
        self.change_places(path, over, old, &top).await?;
        self.made = None;
        Ok(())
    }

    /// Moves the file `over` aside and what was made beside it, `top`, into its place, for the
    /// file `path`.
    async fn change_places(
        &mut self,
        path: &'a str,
        over: &'a str,
        old: &FileState,
        top: &str,
    ) -> Result<(), RpcCallError> {
        let name = self.free_name(old, "before-patch").await?;
        let aside = json!({ "root": old.root, "from": old.name, "to": name });
        let moved = self.call(RENAME, aside).await;
        let moved = self.settled(moved, &[over]);
        let sure = moved.is_ok();
        if let Err(refused) = &moved
            && !refused.is_unsettled()
        {
            return moved;
        }
        let spare = Spare {
            of: over,
            name: name.clone(),
            sure,
        };
        self.spares.push(spare);
        moved?;
        let into = json!({ "root": old.root, "from": top, "to": old.name });
        let placed = self.call(RENAME, into).await;
        let both = if over == path {
            &[path][..]
        } else {
            &[over, path]
        };
        let Err(refused) = self.settled(placed, both) else {
            return Ok(());
        };
        let back = json!({ "root": old.root, "from": name, "to": old.name });
        if refused.is_unsettled() {
            self.gone.push(over);
            return Err(refused);
        }
        let back = self.call(RENAME, back).await;
        match self.settled(back, &[over]) {
            Ok(()) => drop(self.spares.pop()),
            Err(error) if error.is_unsettled() => {
                if let Some(spare) = self.spares.last_mut() {
                    spare.sure = false;
                }
            }
            Err(_) => self.gone.push(over),
        }
        Err(refused)
    }

    /// A name beside `file` that nothing has.
    async fn free_name(&mut self, file: &FileState, ending: &str) -> Result<String, RpcCallError> {
        for tried in 1..=SPARE_NAMES {
            let name = beside(&file.name, ending, tried);
            match self.hash(&file.root, &name).await {
                Err(error) if error.is_missing() => return Ok(name),
                Err(error) if error.is_unsettled() => return Err(error),
                // What is there, if anything, may not be read: the next name.
                Err(error) if !error.is_no_file() => {}
                Ok(_) | Err(_) => {
                    let _infallible = write!(
                        self.notes,
                        "\n`{name}` beside `{}` was there before this patch, maybe left by one that \
                         was stopped: it is as it was.",
                        file.shown
                    );
                }
            }
        }
        Err(format!("no name beside `{}` is free for a spare file", file.shown).into())
    }

    /// Deletes the spares of a patch that is done, or of one that failed those whose text is where
    /// the patch takes it, and says where the others are.
    pub(super) async fn clear_spares(&mut self, done: bool) -> String {
        let mut said = String::new();
        for spare in std::mem::take(&mut self.spares) {
            let Some(file) = self.files.get(spare.of) else {
                continue;
            };
            if done || (self.done.contains(&spare.of) && self.is_taken_home(spare.of)) {
                let hash = file.base_hash.as_deref();
                if self.delete(&file.root, &spare.name, hash).await.is_err() {
                    let _infallible = write!(
                        said,
                        "\nA spare copy of `{}` may be left beside it, in `{}`.",
                        file.shown, spare.name
                    );
                }
                continue;
            }
            let is = if spare.sure { "is kept" } else { "may be" };
            let _infallible = write!(
                said,
                "\nThe text `{}` had before the patch {is} beside it, in `{}`.",
                file.shown, spare.name
            );
        }
        said
    }

    /// Whether the text `path` had is written where the patch takes it.
    fn is_taken_home(&self, path: &str) -> bool {
        self.files.iter().any(|(at, file)| {
            at != path
                && file.text.is_some()
                && file.from.as_deref() == Some(path)
                && self.done.contains(&at.as_str())
        })
    }

    /// Deletes what a failed step made and did not bring to its end, if it is still that, and says
    /// where some may be left. Nothing is touched while a change of it, or of the file it is to be, may
    /// still be made.
    pub(super) async fn clear_made(&mut self) -> String {
        let Some(made) = self.made.take() else {
            return String::new();
        };
        let doubted = self.doubt.contains(&made.path);
        if made.sure && !doubted && self.delete_made(&made).await {
            return String::new();
        }
        let to = self.shown(made.path);
        if made.staged {
            let paths = self.target.paths();
            let at = shown(
                paths,
                &join(paths, made.root, &made.name),
                self.target.base_dir(),
            );
            return format!("\nWhat was to be `{to}` may be left in `{at}`.");
        }
        match made.of {
            Some(of) if !doubted => {
                format!("\nA copy of `{}` may be left in `{to}`.", self.shown(of))
            }
            // The answer says that the file itself may have been changed.
            _ => String::new(),
        }
    }

    /// Whether nothing is left of `made`: a file with the text of the patch or of the file it is a
    /// copy of, and the folders made for it, each only while it is empty (a delete that is not
    /// `recursive` takes no other).
    async fn delete_made(&self, made: &Made<'_>) -> bool {
        match self.hash(made.root, &made.name).await {
            Err(error) if error.is_missing() => {}
            Err(_) => return false,
            Ok(now) => {
                let written = now.is_some() && now == made.hash;
                let ours = written || self.is_copy(made, now.as_deref()).await;
                let at = json!({ "root": made.root, "path": made.name });
                if !ours || self.call(DELETE, at).await.is_err() {
                    return false;
                }
            }
        }
        let mut name = &*made.name;
        while let Some((folder, _)) = name.rsplit_once('/').filter(|_| made.staged) {
            let at = json!({ "root": made.root, "path": folder });
            if self.call(DELETE, at).await.is_err() {
                break;
            }
            name = folder;
        }
        true
    }

    /// Whether the version `now` of `made` is still that of the file it is a copy of.
    async fn is_copy(&self, made: &Made<'_>, now: Option<&str>) -> bool {
        let Some((folder, name)) = made.of.and_then(|of| self.place(of)) else {
            return false;
        };
        self.hash(folder, name)
            .await
            .is_ok_and(|hash| hash.as_deref() == now)
    }
}
