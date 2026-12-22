//! The order a checked patch is written in, so that whatever step fails, or whenever the
//! connection drops, no text the patch keeps is lost (sans I/O): a moved text is written to its
//! new place before its old place is overwritten or deleted, and deletes come last. Where no order
//! does that (two files that swap names), or a write needs the place of another file, the step says
//! whose place it takes: that file is then set aside whole, in the one moment its place is taken.

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::access::PathFlavor;

/// What a patch makes of one file it touches.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Change<'a> {
    /// Whether a file is there now.
    pub(super) existed: bool,
    /// What is to be there after.
    pub(super) after: After<'a>,
}

/// What is to be at a path once the patch is applied.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum After<'a> {
    /// No file.
    Gone,
    /// A file whose text came from this path's file (its own for an edit in place), or from the
    /// patch alone.
    Text(Option<&'a str>),
}

/// One step, by the absolute path it is about.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Step<'a> {
    /// The file `path` is written.
    Write {
        /// Where.
        path: &'a str,
        /// The file whose place it takes: the one at `path`, when another is moved there with its
        /// own access, or one to be gone that stands where a folder above `path` is to be.
        over: Option<&'a str>,
    },
    /// The file is deleted.
    Delete(&'a str),
}

impl<'a> Step<'a> {
    /// The path it is about.
    pub(super) const fn path(self) -> &'a str {
        let (Self::Write { path, .. } | Self::Delete(path)) = self;
        path
    }

    /// Every path it changes.
    pub(super) fn paths(self) -> impl Iterator<Item = &'a str> {
        let over = match self {
            Self::Write { path, over } => over.filter(|over| *over != path),
            Self::Delete(_) => None,
        };
        over.into_iter().chain([self.path()])
    }
}

/// The steps that carry out `changes`: the writes, each once what it takes the place of is written
/// elsewhere or set aside, then the deletes.
pub(super) fn steps<'a>(
    changes: &BTreeMap<&'a str, Change<'a>>,
    paths: PathFlavor,
) -> Vec<Step<'a>> {
    let mut writes: Vec<&'a str> = Vec::new();
    let mut deletes: Vec<&'a str> = Vec::new();
    // Where the text of a file goes when it does not stay.
    let mut homes: BTreeMap<&'a str, &'a str> = BTreeMap::new();
    // The files whose place another one takes, with its own access.
    let mut replaced: BTreeSet<&'a str> = BTreeSet::new();
    for (path, change) in changes {
        match change.after {
            After::Text(from) => {
                writes.push(path);
                if let Some(from) = from.filter(|from| from != path) {
                    homes.insert(from, path);
                    if change.existed {
                        replaced.insert(path);
                    }
                }
            }
            After::Gone if change.existed => deletes.push(path),
            After::Gone => {}
        }
    }
    let mut order: Vec<Step<'a>> = Vec::with_capacity(changes.len());
    while !writes.is_empty() {
        // Where each text waits for another's place (a swap), any goes first: what it takes the
        // place of is set aside.
        let next = writes
            .iter()
            .position(|path| homes.get(path).is_none_or(|home| !writes.contains(home)))
            .unwrap_or(0);
        let path = writes.remove(next);
        let above = deletes.iter().position(|file| paths.within(path, file));
        let over = match above {
            Some(at) => Some(deletes.remove(at)),
            None => replaced.contains(path).then_some(path),
        };
        order.push(Step::Write { path, over });
    }
    order.extend(deletes.into_iter().map(Step::Delete));
    order
}
