//! Git run in a project's folder as the person's terminal would find it: on their login shell's
//! PATH, in the C locale so its words can be read, never asking at a prompt nobody sees, each
//! run within a deadline. Reads take no optional lock, so a read never stands in the way of
//! the person's own Git in a terminal.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use crate::agents::Ran;

use super::op::Limit;

/// How long a read may take.
const READ: Duration = Duration::from_secs(5);
/// How long a read waits once for another Git's index lock to go.
const LOCK_WAIT: Duration = Duration::from_secs(1);

/// Git, found, for one folder.
pub(super) struct Git {
    program: PathBuf,
    path: String,
    root: String,
}

impl Git {
    /// Git for `root`; none when the login shell's PATH has no Git (or the folder's path is no
    /// text Git can be given).
    pub(super) fn find(root: &Path) -> Option<Self> {
        let path = crate::agents::login_path()?;
        let program = crate::agents::which("git", &path)?;
        Some(Self {
            program,
            path,
            root: root.to_str()?.to_string(),
        })
    }

    /// The arguments every call begins with.
    fn args<'a>(&'a self, more: &[&'a str]) -> Vec<&'a str> {
        let mut args = vec![
            "-C",
            &self.root,
            "-c",
            "core.quotepath=false",
            "--literal-pathspecs",
        ];
        args.extend_from_slice(more);
        args
    }

    fn vars(write: bool) -> BTreeMap<String, String> {
        let mut vars = BTreeMap::from([
            ("GIT_TERMINAL_PROMPT".to_string(), "0".to_string()),
            ("LC_ALL".into(), "C".into()),
        ]);
        if write {
            // A merge a pull makes takes Git's own message: no editor opens where nobody sees it.
            vars.insert("GIT_EDITOR".into(), "true".into());
        } else {
            vars.insert("GIT_OPTIONAL_LOCKS".into(), "0".into());
        }
        vars
    }

    /// A read: `git <args>`, within five seconds, its errors apart from its output.
    pub(super) fn read(&self, args: &[&str]) -> Result<Ran, String> {
        let mut all = vec!["-c", "core.fsmonitor=false"];
        all.extend_from_slice(args);
        let args = self.args(&all);
        crate::agents::run_fed(
            &self.program,
            &args,
            &self.path,
            &Self::vars(false),
            READ,
            &[],
        )
    }

    /// A change: `git <args>` with `fed` as its input, within `limit`'s deadline.
    pub(super) fn write(&self, args: &[&str], limit: Limit, fed: &[u8]) -> Result<Ran, String> {
        let most = match limit {
            Limit::Local => Duration::from_secs(30),
            Limit::Commit => Duration::from_secs(600),
            Limit::Network => Duration::from_secs(120),
        };
        let args = self.args(args);
        crate::agents::run_fed(
            &self.program,
            &args,
            &self.path,
            &Self::vars(true),
            most,
            fed,
        )
    }
}

/// Waits, at most a second in steps of 50 ms, for another Git's index lock under `git_dir` to
/// go: a read that comes while the person commits in a terminal reads after it.
pub(super) fn wait_for_lock(git_dir: &Path) {
    let lock = git_dir.join("index.lock");
    let began = Instant::now();
    while lock.exists() && began.elapsed() < LOCK_WAIT {
        crate::backoff(crate::BACKOFF);
    }
}
