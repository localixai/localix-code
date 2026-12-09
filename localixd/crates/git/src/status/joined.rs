//! A status's parts put together, and the wire's status of what `git status` said.

use localixd_contracts::ext::git::{GIT_FILES, GitFile, GitLines, GitOperation, GitStatusResult};
use localixd_contracts::wire::{Count, MAX_SAFE, Open};

use std::collections::BTreeMap;

use crate::porcelain::Parsed;

/// What git ignores under the folder, as its part read it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Ignores {
    /// Git did not say.
    NotRead,
    /// The ignored paths under the folder, the hidden ones left out.
    Read(Vec<String>),
}

/// The remote a push goes to, as its part read it: none when there is no remote.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Pushed {
    /// The remote's name.
    pub remote: Option<String>,
    /// Its address, credentials left out.
    pub url: Option<String>,
    /// The branch its `HEAD` names.
    pub default_branch: Option<String>,
}

/// What each part of a status answered; the asked-for parts are `Some`.
#[derive(Debug, Clone)]
pub struct Said {
    /// The files under the folder and the branch.
    pub files: GitStatusResult,
    /// The staged lines of each file.
    pub staged: Option<BTreeMap<String, GitLines>>,
    /// The unstaged lines of each file.
    pub changed: Option<BTreeMap<String, GitLines>>,
    /// What git ignores.
    pub ignored: Option<Ignores>,
    /// The operation under way.
    pub underway: Option<Open<GitOperation>>,
    /// The remote a push goes to.
    pub pushing: Pushed,
}

/// The status the parts make together; a folder in no repository says nothing more.
#[must_use]
pub fn joined(said: Said) -> GitStatusResult {
    let Said {
        mut files,
        staged,
        changed,
        ignored,
        underway,
        pushing,
    } = said;
    if !files.repository {
        return files;
    }
    if let Some(mut staged) = staged {
        for file in &mut files.files {
            file.staged = staged.remove(&file.path);
        }
    }
    if let Some(mut changed) = changed {
        for file in &mut files.files {
            file.changed = changed.remove(&file.path);
        }
    }
    files.ignored = match ignored {
        None | Some(Ignores::NotRead) => None,
        Some(Ignores::Read(mut paths)) => {
            files.truncated |= paths.len() > GIT_FILES;
            paths.truncate(GIT_FILES);
            Some(paths)
        }
    };
    files.operation = underway;
    files.remote = pushing.remote;
    files.remote_url = pushing.url;
    files.default_branch = pushing.default_branch;
    files
}

/// `file`'s paths made relative to the folder at `prefix` from the top; a rename from outside
/// the folder names no `from`.
pub(super) fn relative(file: &mut GitFile, prefix: &str) {
    if let Some(path) = file.path.strip_prefix(prefix) {
        file.path = path.to_owned();
    }
    file.from = (file.from.take()).and_then(|from| from.strip_prefix(prefix).map(str::to_owned));
}

/// The status of a folder in no repository.
pub(super) fn outside() -> GitStatusResult {
    GitStatusResult {
        repository: false,
        ..result(Parsed::default(), false)
    }
}

/// The wire's status of what `git status` said.
#[must_use]
pub fn result(parsed: Parsed, cut: bool) -> GitStatusResult {
    let Parsed {
        branch,
        files,
        more,
    } = parsed;
    GitStatusResult {
        repository: true,
        branch: branch.branch,
        head: branch.head,
        upstream: branch.upstream,
        ahead: safe(branch.ahead),
        behind: safe(branch.behind),
        files,
        truncated: cut || more,
        operation: None,
        remote: None,
        remote_url: None,
        default_branch: None,
        ignored: None,
        meta: None,
    }
}

fn safe(n: u64) -> Count {
    Count::new(n.min(MAX_SAFE)).unwrap_or(Count::constant::<0>())
}
