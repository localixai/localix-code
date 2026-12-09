//! A file edited in a tab, against the disk as localixd keeps it (`files::ops::Files`): what
//! the page was last told the disk holds, the news of what it holds now, a save that writes
//! only over the version the page was told, and the file's folder heard while its tab is open.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::mpsc::SyncSender;

use super::edit::Work;
use crate::browser::Panel;
use crate::editor::{self, Saved};
use crate::files::ops::{Files, Watching};
use crate::files::text::{self, Shape, Text, Unread, Unwritten};
use crate::projects::ProjectId;

/// Why a file got no tab.
#[derive(Debug)]
pub(super) struct NotOpened {
    pub(super) why: String,
    /// It is there, and not text an editor takes (a picture, a film, an archive): the app the
    /// system opens it with shows it.
    pub(super) outside: bool,
}

/// A file edited in a tab.
pub(super) struct Kept {
    /// The file's real path, and its project with the project's real folder.
    pub(super) path: PathBuf,
    pub(super) project: ProjectId,
    pub(super) root: PathBuf,
    /// What reads, writes and follows it.
    pub(super) files: Arc<dyn Files>,
    /// The path as the tab says it: from the project's folder, where it is under it.
    pub(super) shown: String,
    /// What the page was last told the disk holds; none: the file is gone.
    pub(super) held: Option<Text>,
    /// How the disk last wrote the file's text: a file that went is written so again.
    pub(super) shape: Shape,
    pub(super) unsaved: bool,
    /// The place to show as the page loads, once.
    pub(super) at: Option<editor::At>,
    /// What the person has selected in the page, as it last said (none as it loads).
    pub(super) selected: editor::Selected,
    pub(super) panel: Option<Arc<Panel>>,
    /// The file's folder, heard while the tab is open.
    pub(super) watch: Option<Watching>,
    /// Where its worker is handed work: a file that moved is heard, and told, from there.
    pub(super) work: Option<SyncSender<Work>>,
}

impl Kept {
    pub(super) fn name(&self) -> String {
        (self.path.file_name()).map_or_else(String::new, |name| name.to_string_lossy().into_owned())
    }

    /// The file's text as the page was last told the disk holds it; empty once the file is gone.
    pub(super) fn text(&self) -> &str {
        self.held.as_ref().map_or("", |held| held.text.as_str())
    }

    /// The frames that tell the page what the disk holds now, when it is not what the page
    /// was told. What an editor does not take (the file made a picture) is not told: the page
    /// keeps its text, and a save says why it is not written.
    pub(super) fn disk(&mut self) -> Vec<String> {
        let now = self.files.read(&self.root, &self.rel());
        if let (Some(held), Ok(now)) = (&self.held, &now)
            && now.stamp.same_bytes(&held.stamp)
        {
            return vec![];
        }
        match now {
            Ok(now) => {
                let frame = editor::disk(&now.text);
                self.shape = now.shape;
                self.held = Some(now);
                vec![frame]
            }
            Err(Unread::Gone) if self.held.take().is_some() => vec![editor::gone()],
            Err(_) => vec![],
        }
    }

    /// `mine` written as the file, unless another hand wrote the file since the page was
    /// told: then nothing is written, and the page is told what the disk holds. A file that
    /// went is made again.
    pub(super) fn save(&mut self, mine: String) -> Vec<String> {
        let rel = self.rel();
        let base = self.held.as_ref().map(|held| &held.stamp);
        let mut written = self.files.write(&self.root, &rel, &mine, self.shape, base);
        if written == Err(Unwritten::Moved) {
            match self.files.read(&self.root, &rel) {
                Ok(now) => {
                    let frame = editor::disk(&now.text);
                    self.shape = now.shape;
                    self.held = Some(now);
                    return vec![frame, editor::saved(Saved::Conflict)];
                }
                // Gone since the page was told: made again.
                Err(Unread::Gone) => {
                    self.held = None;
                    written = self.files.write(&self.root, &rel, &mine, self.shape, None);
                }
                Err(_) => {
                    let why = "the file on disk is no longer text an editor takes";
                    return vec![editor::saved(Saved::Failed(why))];
                }
            }
        }
        match written {
            Ok(stamp) => {
                self.held = Some(Text {
                    text: mine,
                    shape: self.shape,
                    stamp,
                });
                vec![editor::saved(Saved::Kept)]
            }
            Err(Unwritten::Moved) => vec![editor::saved(Saved::Conflict)],
            Err(Unwritten::Failed(why)) => vec![editor::saved(Saved::Failed(&why))],
        }
    }

    /// The file's path from its project's folder, as localixd takes one.
    pub(super) fn rel(&self) -> String {
        rel(&self.path, &self.root)
    }
}

/// `path` (a real path under `root`) from `root`, its names joined by `/`.
pub(super) fn rel(path: &Path, root: &Path) -> String {
    let under = path.strip_prefix(root).unwrap_or(path);
    let names: Vec<String> = (under.components())
        .map(|name| name.as_os_str().to_string_lossy().into_owned())
        .collect();
    names.join("/")
}

/// `path` said as a tab says it: from `root` where it is under it.
pub(super) fn shown(path: &Path, root: &Path) -> String {
    let under = root.canonicalize().ok();
    let short = under.and_then(|root| path.strip_prefix(root).ok().map(Path::to_path_buf));
    short.as_deref().unwrap_or(path).display().to_string()
}

/// The file at `path` (as it really is) held to its project at `root`: a tab is of one project,
/// and what an agent reads through it is that project's.
pub(super) fn within(path: &Path, root: &Path) -> Result<(), NotOpened> {
    let root = root.canonicalize().unwrap_or_else(|_| root.to_path_buf());
    match path.starts_with(&root) {
        true => Ok(()),
        false => Err(NotOpened {
            why: format!(
                "{} is not inside {}: only the project's files open in an editor",
                path.display(),
                root.display()
            ),
            outside: false,
        }),
    }
}

/// Why `asked` is not read as text, in words for whoever asked for its tab.
pub(super) fn not_opened(asked: &Path, why: &Unread) -> NotOpened {
    let said = asked.display();
    let (why, outside) = match why {
        Unread::Gone => (format!("there is no file {said}"), false),
        Unread::Folder => (
            format!("{said} is a folder: an editor's tab holds one file"),
            false,
        ),
        Unread::Large(len) => (
            format!(
                "{said} is {} MB: an editor takes text up to {} MB",
                len.div_ceil(1024 * 1024),
                text::LARGEST / (1024 * 1024)
            ),
            true,
        ),
        Unread::Binary => (
            format!("{said} is not text (UTF-8): an editor does not take it"),
            true,
        ),
        Unread::Failed(why) => (format!("{said} could not be read: {why}"), false),
    };
    NotOpened { why, outside }
}

/// The folder of `kept`'s file heard: each change in it is `work`'s to look at.
pub(super) fn watched(kept: &Kept, work: SyncSender<Work>) -> Option<Watching> {
    let file = kept.rel();
    let folder = file
        .rsplit_once('/')
        .map_or("", |(folder, _)| folder)
        .to_owned();
    let heard = Arc::new(move |dirs: Option<&[String]>| {
        if dirs.is_none_or(|dirs| dirs.contains(&folder)) {
            // Full: a look at the disk waits already, and sees this change too.
            let _ = work.try_send(Work::Disk);
        }
    });
    let watch = kept.files.watch(&kept.root, heard);
    watch
        .inspect_err(|why| log::warn!("files: {} is not watched: {why}", kept.path.display()))
        .ok()
}
