//! A daemon's own folder for one run (`LOCALIXD_HOME`), made fresh and removed after
//! (test-fixture-raii), with one harness: the test kit's scripted fake agent (`fake-agent`), and
//! the registry kept, fresh and empty, as on a machine set up already: the daemon fetches no
//! registry and installs no adapter, so nothing of the machine's or the network's enters a run.
//! Its `daemon.toml` turns off learning the harnesses before any session (`[harnesses] learn`):
//! a harness started at the daemon's start, beside a case's own calls, would make a run's
//! messages depend on which came first.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use localixd_os::{Native, Places as _};

static MADE: AtomicU64 = AtomicU64::new(0);

/// Narrows `path` to its owner, as the daemon keeps its folder and files (S4): on Unix to `mode`;
/// on Windows a folder made in the user's own temporary folder is the user's already, and the
/// daemon puts its access list on what it holds itself.
///
/// # Errors
/// What the system said.
#[cfg(unix)]
pub fn owner_only(path: &Path, mode: u32) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt as _;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode))
}

/// Narrows `path` to its owner, as the daemon keeps its folder and files (S4): on Unix to `mode`;
/// on Windows a folder made in the user's own temporary folder is the user's already, and the
/// daemon puts its access list on what it holds itself.
///
/// # Errors
/// What the system said (nothing is at `path`).
#[cfg(not(unix))]
pub fn owner_only(path: &Path, _mode: u32) -> std::io::Result<()> {
    std::fs::metadata(path).map(drop)
}

/// `path` with `end` added to its name: the folder beside the daemon's own.
fn beside(path: &Path, end: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(end);
    PathBuf::from(name)
}

/// Three folders of this run's own under `temp`, each made new: the daemon's, the one sessions
/// work in and the one first on its PATH. A name another run left behind is passed over, never
/// taken: a process's number comes round again, and a run that was killed leaves its folders,
/// so a folder taken as it stood handed a new daemon an old one's keys and files (one case in
/// some fifty then answered with a machine's id where its trace has none).
///
/// # Panics
/// When the system's temporary folder cannot be written: the run cannot start.
fn fresh(temp: &Path) -> (PathBuf, PathBuf, PathBuf) {
    loop {
        let made = MADE.fetch_add(1, Ordering::Relaxed);
        let name = format!("localixd-conformance-{}-{made}", std::process::id());
        let path = temp.join(name);
        let (work, bin) = (beside(&path, "-work"), beside(&path, "-bin"));
        if path.exists() || work.exists() || bin.exists() {
            continue;
        }
        match std::fs::create_dir(&path) {
            Ok(()) => {}
            // Another thread or process took the name between the look and the making.
            Err(taken) if taken.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => panic!("{}: {error}", path.display()),
        }
        std::fs::create_dir(&work).unwrap();
        std::fs::create_dir(&bin).unwrap();
        return (path, work, bin);
    }
}

/// What every run's `daemon.toml` says besides a case's own tables.
const SETTLED: &str = "[harnesses]\nlearn = false\n";

/// A fresh daemon folder, a folder outside it for sessions to work in (the daemon refuses a
/// session in its own folder), and an empty folder first on the daemon's PATH (where a case
/// puts a command the daemon is to find), all removed when dropped.
#[derive(Debug)]
pub struct Home {
    path: PathBuf,
    work: PathBuf,
    bin: PathBuf,
}

impl Home {
    /// Makes the folder (0700, as the daemon wants it) and its `harnesses.toml`.
    ///
    /// # Panics
    /// When the system's temporary folder cannot be written: the run cannot start.
    #[must_use]
    pub fn new() -> Self {
        // The system's temporary folder by its real path (on macOS `/var` is a link to
        // `/private/var`): the daemon answers a folder by its real path (S2), so a client that
        // names it otherwise would put two spellings of one folder in the trace.
        let temp = Native::real(&std::env::temp_dir()).unwrap();
        let (path, work, bin) = fresh(&temp);
        owner_only(&path, 0o700).unwrap();
        let fake = serde_json::Value::from(crate::fake_agent().display().to_string());
        let harnesses = format!(
            "default = \"fake\"\n\n\
             [[harness]]\nid = \"fake\"\nname = \"Fake\"\nargv = [{fake}]\n"
        );
        std::fs::write(path.join("harnesses.toml"), harnesses).unwrap();
        std::fs::write(path.join("daemon.toml"), SETTLED).unwrap();
        let registry = r#"{"url":"https://r.example/registry.json","fetchedAt":"2026-11-28T00:00:00.000Z","entries":[],"icons":{}}"#;
        std::fs::write(path.join("registry.cache.json"), registry).unwrap();
        Self { path, work, bin }
    }

    /// The folder first on the daemon's PATH, empty unless a case puts a command there.
    #[must_use]
    pub fn bin(&self) -> &Path {
        &self.bin
    }

    /// The folder sessions work in.
    #[must_use]
    pub fn work(&self) -> &Path {
        &self.work
    }

    /// The folder.
    #[must_use]
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Writes `daemon.toml` as `tables` and the run's own `[harnesses]`.
    ///
    /// # Errors
    /// The file could not be written.
    pub fn settings(&self, tables: &str) -> std::io::Result<()> {
        std::fs::write(
            self.path.join("daemon.toml"),
            format!("{tables}\n{SETTLED}"),
        )
    }

    /// The agent keeps its sessions in a file of this folder from now on, as the agents people run
    /// do, so a daemon started again finds them. `more` is the rest of its environment, each
    /// `, NAME = "value"`. Said once, before the agent is started.
    ///
    /// # Errors
    /// `harnesses.toml` could not be read or written.
    pub fn agent_keeps_sessions(&self, more: &str) -> std::io::Result<()> {
        let state = self.path.join("agent-sessions.json");
        let state = serde_json::Value::from(state.display().to_string());
        let config = self.path.join("harnesses.toml");
        let harnesses = std::fs::read_to_string(&config)?;
        let env = format!("env = {{ FAKE_AGENT_STATE = {state}{more} }}\n");
        std::fs::write(&config, harnesses + &env)
    }
}

impl Default for Home {
    fn default() -> Self {
        Self::new()
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        // A folder that cannot be removed is left in the temporary folder; the run's verdict
        // stands.
        for folder in [&self.path, &self.work, &self.bin] {
            if let Err(error) = std::fs::remove_dir_all(folder) {
                eprintln!("conformance: {} left behind: {error}", folder.display());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Home, MADE, beside};
    use localixd_os::{Native, Places as _};
    use std::sync::atomic::Ordering;

    #[test]
    fn a_folder_another_run_left_is_never_taken() {
        let temp = Native::real(&std::env::temp_dir()).unwrap();
        // The next names this process would take, as a run killed under the same number left
        // them: the daemon's folder with a key in it, or only one of the folders beside it.
        let next = MADE.load(Ordering::Relaxed);
        let mut left = Vec::new();
        for made in next..next + 64 {
            let name = format!("localixd-conformance-{}-{made}", std::process::id());
            let path = temp.join(name);
            let stale = if made % 2 == 0 {
                path
            } else {
                beside(&path, "-work")
            };
            if std::fs::create_dir(&stale).is_ok() {
                std::fs::write(stale.join("device.key"), "another run's").unwrap();
                left.push(stale);
            }
        }
        let home = Home::new();
        assert!(!home.path().join("device.key").exists());
        assert!(!home.work().join("device.key").exists());
        assert!(std::fs::read_dir(home.work()).unwrap().next().is_none());
        assert!(
            !left
                .iter()
                .any(|stale| stale == home.path() || stale == home.work())
        );
        for stale in left {
            std::fs::remove_dir_all(stale).unwrap();
        }
    }
}
