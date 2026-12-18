//! The harnesses checked against this machine again, on the events the core asks one for (the
//! daemon's start, a change heard in a `PATH` or install folder, a harness that did not start, a
//! client's refresh), never on a timer, one at a time: first the warm-up (`crate::warm`: the
//! registry kept fresh, the adapters of the agents on PATH installed or upgraded, each step
//! reported), then every source read and every command checked as at boot (`boot::harnesses`).
//! The versions the commands printed are kept between checks (`crate::probes`), so a check runs
//! no process for a command whose file did not change. A client's refresh first reads the login
//! shell's `PATH` again (`crate::login_path`, one deadline), so an agent installed since the start
//! into a folder that `PATH` did not list is found, and the core follows the new folders.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

use localixd_core::{HarnessEntry, Input};
use tokio::sync::{Mutex, watch};

use crate::adapters::Mailbox;
use crate::boot;
use crate::log::Logger;
use crate::probes::Probes;
use crate::shell::Mail;
use crate::warm::{Warm, warm};

/// What a check needs: the daemon's folder, its environment (its `PATH` widened again by each
/// client's refresh), its log, and the versions printed so far.
#[derive(Debug)]
pub struct Catalog {
    home: PathBuf,
    /// The environment as last read: a message, never a lock (P2).
    env: watch::Sender<Arc<BTreeMap<String, String>>>,
    log: Logger,
    /// Taken by the one check running (the core starts one at a time), never held across
    /// another lock.
    probes: Mutex<Probes>,
}

impl Catalog {
    /// The catalog of the daemon whose folder is `home`, with the versions its boot printed.
    #[must_use]
    pub fn new(
        home: PathBuf,
        env: BTreeMap<String, String>,
        log: Logger,
        probes: Probes,
    ) -> Arc<Self> {
        Arc::new(Self {
            home,
            env: watch::Sender::new(Arc::new(env)),
            log,
            probes: Mutex::new(probes),
        })
    }

    /// The daemon's folder.
    #[must_use]
    pub fn home(&self) -> &std::path::Path {
        &self.home
    }

    /// The daemon's environment as last read.
    #[must_use]
    pub fn env(&self) -> Arc<BTreeMap<String, String>> {
        Arc::clone(&self.env.borrow())
    }

    /// Reads the login shell's `PATH` again and keeps its folders the environment lacks, after its
    /// own (`login_path::widen`: one deadline, its output bounded; a shell that fails changes
    /// nothing). The `PATH`'s absolute folders after it.
    pub async fn reread_path(&self) -> Vec<String> {
        let mut env = BTreeMap::clone(&self.env());
        crate::login_path::widen(&mut env, self.log).await;
        let folders = path_folders(&env);
        self.env.send_replace(Arc::new(env));
        folders
    }
}

/// The absolute folders of `env`'s `PATH`, as std splits it on this system, in order.
#[must_use]
pub fn path_folders(env: &BTreeMap<String, String>) -> Vec<String> {
    env.get("PATH").map_or_else(Vec::new, |path| {
        std::env::split_paths(path)
            .filter(|folder| folder.is_absolute())
            .map(|folder| folder.to_string_lossy().into_owned())
            .collect()
    })
}

/// Every harness checked now, as the core keeps them; or why the check could not be made. The
/// warm-up runs first and reports its steps to `mailbox`; with `network` (a client's refresh)
/// the registry is fetched again whatever its age.
///
/// # Errors
/// Why not, in words: no catalog given yet, or a source that no longer reads.
pub async fn check(
    catalog: Option<Arc<Catalog>>,
    network: bool,
    mailbox: &Mailbox,
) -> Result<Vec<HarnessEntry>, String> {
    let Some(catalog) = catalog else {
        return Err("the daemon's harnesses are not set up".to_owned());
    };
    let mut probes = catalog.probes.lock().await;
    if network {
        let path = catalog.reread_path().await;
        drop(mailbox.send(Mail::Input(Input::Path { path })).await);
    }
    let env = catalog.env();
    let given = Warm {
        home: &catalog.home,
        env: &env,
        log: catalog.log,
        mailbox: Some(mailbox),
    };
    let outcome = warm(given, network, &mut probes).await;
    let found = match (!outcome.changed).then_some(outcome.harnesses).flatten() {
        Some(found) => found,
        None => boot::harnesses_with(&catalog.home, &env, &mut probes)
            .await
            .map_err(|error| error.to_string())?,
    };
    Ok(found.resolved.iter().map(boot::entry).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A login shell that prints a `PATH` with a folder the daemon's lacks, as one does once an
    /// installer added its folder to the person's profile.
    #[tokio::test]
    async fn a_refresh_reads_the_login_shells_path_again() {
        let folder = std::env::temp_dir().join(format!("localixd-catalog-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let shell = folder.join("shell");
        std::fs::write(&shell, "#!/bin/sh\necho /usr/bin:/bin:/opt/new/bin\n").unwrap();
        <localixd_os::Native as localixd_os::PrivateFiles>::mark_executable(&shell).unwrap();
        let env = BTreeMap::from([
            ("PATH".to_owned(), "/usr/bin:/bin".to_owned()),
            ("SHELL".to_owned(), shell.to_string_lossy().into_owned()),
        ]);
        let log = Logger::from_env(Some("off"));
        let catalog = Catalog::new(folder.clone(), env, log, Probes::default());
        let folders = catalog.reread_path().await;
        let widened =
            <localixd_os::Native as localixd_os::Shell>::login_env(&shell.to_string_lossy())
                .is_some();
        if widened {
            assert_eq!(folders, ["/usr/bin", "/bin", "/opt/new/bin"]);
            assert_eq!(catalog.env()["PATH"], "/usr/bin:/bin:/opt/new/bin");
        } else {
            // A system with no login shell keeps the daemon's own `PATH`.
            assert_eq!(catalog.env()["PATH"], "/usr/bin:/bin");
        }
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
