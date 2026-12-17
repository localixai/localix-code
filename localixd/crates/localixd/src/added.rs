//! `localixd harness available | add | remove`: agents from the public ACP registry, installed as
//! data (`harnesses.installed.json`), never as code. What one becomes is `localixd-registry`'s:
//! a build checked against its SHA-256, or an npm package's tarball checked against its SHA-512
//! and run with the person's `node` (`npm.rs`); nothing runs unchecked. This reads and writes the
//! daemon's folder and says what happened. The daemon has no harness of its own (D1): every one
//! it runs is added here or written in `harnesses.toml`.

use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use localixd_config::json::Installed;
use localixd_contracts::ids::HarnessId;
use localixd_harness::definition::{EnvName, HarnessDefinition};
use localixd_registry::Entry;

use crate::install::{InstallError, Limits};
use crate::listing::failed;
use crate::progress::Progress;
use crate::registry::{RegistryError, Source, refresh};

/// Why a command of the group failed.
#[derive(Debug, thiserror::Error)]
pub enum AddError {
    /// Why the change was refused, said to the person as it is.
    #[error("{0}")]
    Refused(String),
    /// The daemon's folder or a runtime could not be had.
    #[error(transparent)]
    Boot(#[from] crate::boot::BootError),
    /// A change tried and failed on the person's files (`harnesses.toml`).
    #[error("{0}")]
    Failed(String),
    /// The registry could not be read.
    #[error(transparent)]
    Registry(#[from] RegistryError),
    /// The build could not be installed.
    #[error(transparent)]
    Install(#[from] InstallError),
    /// `harnesses.installed.json` could not be read or written.
    #[error("{}: {source}", .path.display())]
    Installed {
        /// The file.
        path: PathBuf,
        /// What is wrong.
        #[source]
        source: Box<dyn std::error::Error + Send + Sync>,
    },
    /// No runtime could be made.
    #[error("the runtime: {0}")]
    Runtime(#[source] std::io::Error),
}

/// The group's three commands.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Added {
    /// Every agent the registry lists, and how each would run here.
    Available,
    /// One of them added.
    Add {
        /// Its registry id.
        id: String,
        /// Install it again.
        force: bool,
    },
    /// An added one taken away: a whole entry of `harnesses.toml`, or an agent of the registry with
    /// its download (`defined::remove`, the path `harnesses/remove` takes).
    Remove {
        /// Its id.
        id: String,
    },
}

/// Runs `command` on a runtime of its own; its exit code.
pub fn run(command: &Added) -> ExitCode {
    let env: BTreeMap<String, String> = <localixd_os::Native as localixd_os::Places>::environment();
    let outcome = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(AddError::Runtime)
        .and_then(|runtime| {
            let home = crate::boot::home(&env)?;
            runtime.block_on(async {
                match command {
                    Added::Available => available(&home, &env).await,
                    Added::Add { id, force } => {
                        let watching = crate::progress::watch(&env);
                        let added = add(
                            &home,
                            id,
                            *force,
                            &env,
                            Limits::default(),
                            watching.progress(),
                        )
                        .await;
                        watching.finish().await;
                        added.map(|added| added.report)
                    }
                    Added::Remove { id } => crate::defined::remove_named(&home, id),
                }
            })
        });
    match outcome {
        Ok(text) => {
            // A reader that stopped early (`| head`) is not a failure of the command.
            drop(std::io::stdout().write_all(text.as_bytes()));
            ExitCode::SUCCESS
        }
        Err(error) => failed(&error),
    }
}

mod available;
mod npm;
mod store;

pub use available::{available, registry_agents};
use store::{agents, prune_builds, write_installed};
pub(crate) use store::{install_entry, installed_version, read_installed};

/// The registry's agents, fetched now and kept as the cache, so the daemon finds the agents
/// already installed here from it at its next start.
async fn entries(source: &Source, home: &Path) -> Result<Vec<Entry>, AddError> {
    let (cache, refused) = refresh(source, home).await?;
    if !refused.is_empty() {
        drop(writeln!(
            std::io::stderr(),
            "{} registry entries could not be read and are left out",
            refused.len()
        ));
    }
    Ok(cache.entries)
}

/// Why `id` may not be installed as `entry` now.
fn refusal(
    home: &Path,
    id: &str,
    installed: &Installed,
    version: Option<&str>,
    force: bool,
) -> Option<String> {
    if HarnessId::try_from(id.to_owned()).is_err() {
        return Some(format!(
            "{id} is not an agent id (lowercase letters, digits, dashes)"
        ));
    }
    if force {
        return None;
    }
    let existing = installed
        .definitions()
        .iter()
        .find(|definition| definition.id.as_str() == id)?;
    let same = match (installed_version(home, existing), version) {
        (Some(at), Some(wanted)) => at == wanted,
        _ => true,
    };
    same.then(|| format!("{id} is already added; --force installs it again"))
}

fn report(kind: &str, definition: &HarnessDefinition, entry: &Entry, notes: &[String]) -> String {
    let id = &definition.id;
    let argv = serde_json::to_string(&definition.argv).unwrap_or_default();
    let mut text = format!(
        "added {id} {} ({kind})\n  argv: {argv}\n",
        entry.version.as_str()
    );
    if let Some(env) = &definition.env {
        let names: Vec<&str> = env.keys().map(EnvName::as_str).collect();
        let _ = writeln!(text, "  env from the registry: {}", names.join(", "));
    }
    for note in notes {
        let _ = writeln!(text, "  note: {note}");
    }
    let _ = write!(
        text,
        "\nIt gets only PATH, HOME, the locale and proxies from your environment.\n\
         To pass more (an API key it reads, say), add to harnesses.toml:\n\n  [[harness]]\n  id = \"{id}\"\n  extends = \"{id}\"\n  \
         passEnv = [\"NAME_IT_READS\"]\n\nThen: localixd harness check {id}\n"
    );
    text
}

/// What `add` did: the report for the person, and the notes in it, one each.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AddedAgent {
    /// What to tell the person, in full.
    pub report: String,
    /// What they should know of it.
    pub notes: Vec<String>,
}

/// Installs the registry's agent `id` as a harness of this daemon.
///
/// # Errors
/// [`AddError`] when it may not be added, the registry cannot be read, or its build cannot be
/// installed.
pub async fn add(
    home: &Path,
    id: &str,
    force: bool,
    env: &BTreeMap<String, String>,
    limits: Limits,
    progress: &Progress,
) -> Result<AddedAgent, AddError> {
    let installed = read_installed(home)?;
    if HarnessId::try_from(id.to_owned()).is_err()
        && let Some(refused) = refusal(home, id, &installed, None, force)
    {
        return Err(AddError::Refused(refused));
    }
    let source = Source::from_env(env);
    let entries = progress
        .step("Reading the ACP registry", entries(&source, home))
        .await?;
    let entry = entries
        .into_iter()
        .find(|candidate| candidate.id == id)
        .ok_or_else(|| {
            AddError::Refused(format!(
                "the registry lists no agent {id}; localixd harness available"
            ))
        })?;
    if let Some(refused) = refusal(home, id, &installed, Some(entry.version.as_str()), force) {
        return Err(AddError::Refused(refused));
    }
    let (kind, definition, notes) = install_entry(home, &entry, env, limits, progress, &[]).await?;
    let report = report(kind, &definition, &entry, &notes);
    Ok(AddedAgent { report, notes })
}

/// Takes an added harness out of the installed file, and its builds off the disk.
///
/// # Errors
/// [`AddError::Refused`] when `id` was not added.
pub fn remove(home: &Path, id: &str) -> Result<String, AddError> {
    if HarnessId::try_from(id.to_owned()).is_err() {
        return Err(AddError::Refused(format!("{id} is not an agent id")));
    }
    let installed = read_installed(home)?;
    if !installed
        .definitions()
        .iter()
        .any(|definition| definition.id.as_str() == id)
    {
        return Err(AddError::Refused(format!(
            "{id} was not added; localixd harnesses lists what there is"
        )));
    }
    let kept = installed
        .definitions()
        .iter()
        .filter(|each| each.id.as_str() != id)
        .cloned()
        .collect();
    write_installed(home, kept)?;
    prune_builds(&agents(home), id, &[]);
    Ok(format!("removed {id}\n"))
}
