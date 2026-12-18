//! The files of a root as a search reads them: what `git ls-files`
//! lists when the root is in a repository, else a walk. Neither runs here: the git command is a
//! plan (`GIT_ARGS`, `LISTING_BYTES`) the process adapter runs, and its output is read by
//! [`from_git`]; the walk is a machine ([`Walk`]) that names the next folder to list and is fed
//! its entries by the file system adapter.

use std::path::Path;

use localixd_contracts::ext::files::SEARCH_FILES;

/// The files of a root, relative to it, and whether the list was cut.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Listing {
    /// Relative, `/`-separated paths; at most [`SEARCH_FILES`].
    pub files: Vec<String>,
    /// Not every file was listed.
    pub truncated: bool,
}

/// What git is asked, after `git -C <root>`: tracked files and untracked ones not ignored,
/// NUL-separated, names as they are (`core.quotepath=false`), each once. Run with `GIT_*` cleared,
/// `GIT_TERMINAL_PROMPT=0`, `GIT_OPTIONAL_LOCKS=0`, `LC_ALL=C`, and given up on after
/// [`GIT_TIMEOUT_MS`], as the git package runs git.
pub const GIT_ARGS: &[&str] = &[
    "-c",
    "core.quotepath=false",
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
    "--deduplicate",
];

/// How much of `git ls-files` is read at most; past it git is stopped and the listing is cut.
pub const LISTING_BYTES: usize = 64 * 1024 * 1024;

/// How long `git ls-files` may run.
pub const GIT_TIMEOUT_MS: u64 = 10_000;

/// Folders a walk never enters: a repository's own store, and installed packages.
pub const SKIPPED: &[&str] = &[".git", "node_modules"];

/// How deep a walk goes at most.
pub const WALK_DEPTH: usize = 64;

/// Maximum folders queued in a walk (S6) so deep empty directory trees stay bounded.
const MAX_WALK_FOLDERS: usize = 65_536;

/// `git ls-files -z`'s output as a listing; `cut` when more than [`LISTING_BYTES`] came and git
/// was stopped, so the last path may be partial and is dropped. A repository nested in the root
/// and not tracked is listed as `folder/`: not a file. Names are read as UTF-8, a byte that is not
/// replaced as `TextDecoder` replaces it.
#[must_use]
pub fn from_git(stdout: &[u8], cut: bool) -> Listing {
    let mut parts = stdout.split(|&byte| byte == 0).peekable();
    let mut files = Vec::with_capacity(SEARCH_FILES.min(1024));
    let mut more = false;
    while let Some(part) = parts.next() {
        if cut && parts.peek().is_none() {
            break;
        }
        if part.is_empty() || part.ends_with(b"/") {
            continue;
        }
        if files.len() == SEARCH_FILES {
            more = true;
            break;
        }
        files.push(String::from_utf8_lossy(part).into_owned());
    }
    Listing {
        files,
        truncated: cut || more,
    }
}

/// Whether a walk of `root` may go below the root's own entries. Not when `root` is the person's
/// `home` or a folder that holds it: a home is no project, and below it are the person's media
/// and other apps' data, which a system may guard with a question of its own that a search
/// would make it ask. Any other root, a project inside the home among them, is walked whole.
#[must_use]
pub fn walks_below(root: &Path, home: Option<&Path>) -> bool {
    home.is_none_or(|home| !home.starts_with(root))
}

/// A walk of a root, breadth first, never through a link, skipping [`SKIPPED`] folders; at most
/// [`SEARCH_FILES`] files and [`WALK_DEPTH`] levels, or one level ([`Walk::root_only`]). Asked
/// [`Walk::next_folder`], it names the folder to list next; fed that folder's entries, it moves on.
#[derive(Debug, Clone)]
pub struct Walk {
    files: Vec<String>,
    levels: usize,
    level: Vec<String>,
    next: Vec<String>,
    at: usize,
    depth: usize,
    truncated: Option<bool>,
}

impl Default for Walk {
    fn default() -> Self {
        Self::new()
    }
}

impl Walk {
    /// A walk that lists the root (`""`) first.
    #[must_use]
    pub fn new() -> Self {
        Self {
            files: Vec::with_capacity(1024),
            levels: WALK_DEPTH,
            level: vec![String::new()],
            next: Vec::new(),
            at: 0,
            depth: 0,
            truncated: None,
        }
    }

    /// A walk of the root's own entries alone, for a root [`walks_below`] keeps a walk out of:
    /// its files are listed, its folders are not gone into, and the listing says it was cut.
    #[must_use]
    pub fn root_only() -> Self {
        Self {
            levels: 1,
            ..Self::new()
        }
    }

    /// The folder to list next, relative to the root; `None` once the walk is over.
    #[must_use]
    pub fn next_folder(&self) -> Option<&str> {
        if self.truncated.is_some() {
            return None;
        }
        self.level.get(self.at).map(String::as_str)
    }

    /// The entries of the folder [`Walk::next_folder`] named, as `(name, is a folder)`; a link
    /// is not a folder. An unreadable folder is fed no entries.
    pub fn entries<'n>(&mut self, entries: impl IntoIterator<Item = (&'n str, bool)>) {
        let Some(folder) = self.next_folder().map(str::to_owned) else {
            return;
        };
        for (name, folder_kind) in entries {
            let path = if folder.is_empty() {
                name.to_owned()
            } else {
                format!("{folder}/{name}")
            };
            if !folder_kind {
                self.files.push(path);
            } else if !SKIPPED.contains(&name) {
                if self.level.len().saturating_add(self.next.len()) >= MAX_WALK_FOLDERS {
                    self.truncated = Some(true);
                    return;
                }
                self.next.push(path);
            }
            if self.files.len() >= SEARCH_FILES {
                self.truncated = Some(true);
                return;
            }
        }
        self.at = self.at.saturating_add(1);
        if self.at == self.level.len() {
            self.level = std::mem::take(&mut self.next);
            self.at = 0;
            self.depth = self.depth.saturating_add(1);
            if self.level.is_empty() {
                self.truncated = Some(false);
            } else if self.depth == self.levels {
                self.truncated = Some(true);
            }
        }
    }

    /// What the walk found.
    #[must_use]
    pub fn finish(self) -> Listing {
        Listing {
            truncated: self.truncated.unwrap_or(true),
            files: self.files,
        }
    }
}
