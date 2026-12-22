//! This machine's links as the access tests place them: a folder read is answered by its real
//! path, each link it passes through followed, and which folders were read is kept.

use localixd_core::FolderRead;

/// The links placed, each `from` pointing to `to`, and the folders read since.
#[derive(Debug, Default)]
pub(crate) struct Links {
    placed: Vec<(String, String)>,
    /// Links that come to be once a folder was read, in place of what was there.
    swapped: Vec<(String, String)>,
    read: Vec<String>,
}

impl Links {
    /// Places a link at `from` that points to `to`: a folder under it is read as under `to`.
    pub(crate) fn place(&mut self, from: &str, to: &str) {
        self.placed.push((from.to_owned(), to.to_owned()));
    }

    /// The folder `from` is itself for one more read, then a link to `to` put in its place.
    pub(crate) fn swap_once_read(&mut self, from: &str, to: &str) {
        self.swapped.push((from.to_owned(), to.to_owned()));
    }

    /// What this machine says a folder is: its real path, links followed.
    pub(crate) fn read(&mut self, path: &str) -> FolderRead {
        self.read.push(path.to_owned());
        let through = self.placed.iter().find_map(|(from, to)| {
            let rest = path.strip_prefix(from.as_str())?;
            (rest.is_empty() || rest.starts_with('/')).then(|| format!("{to}{rest}"))
        });
        if let Some(at) = self.swapped.iter().position(|(from, _)| from == path) {
            self.placed.insert(0, self.swapped.remove(at));
        }
        FolderRead::Real(through.unwrap_or_else(|| path.to_owned()))
    }

    /// The folders this machine was asked of, taken.
    pub(crate) fn asked(&mut self) -> Vec<String> {
        std::mem::take(&mut self.read)
    }
}
