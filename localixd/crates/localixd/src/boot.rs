//! The daemon's start: its folder, the harnesses of every source merged and checked against this
//! machine (commands found on PATH, versions asked once each, all at once), the store opened, and
//! the core's [`Boot`] made from them. Every read of the machine is here or in the adapters it
//! calls; what the answers mean is `localixd-config`'s.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use localixd_config::daemon::DaemonSettings;
use localixd_config::harnesses::UserConfig;
use localixd_config::json::Installed;
use localixd_config::merge::{Sources, merge_definitions};
use localixd_config::probe::{commands_to_find, versions_to_ask};
use localixd_config::resolve::{HarnessState, Machine, ResolvedHarness, resolve_harnesses};
use localixd_contracts::ext::harnesses::HarnessSummary;
use localixd_core::{Boot, HarnessEntry, Launch, Learning};
use localixd_os::{Native, Places as _, PrivateFiles as _};

use crate::probes::Probes;

mod error;
mod named;

pub use error::BootError;

/// The daemon's own folder (`LOCALIXD_HOME`, else the system's, `localixd_os::Places`: on Unix
/// `~/.localixd`), made and kept its owner's alone (0700 on Unix, S4).
///
/// # Errors
/// [`BootError::Home`] when it cannot be made or made private.
pub fn home(env: &BTreeMap<String, String>) -> Result<PathBuf, BootError> {
    let path = env
        .get("LOCALIXD_HOME")
        .map_or_else(|| Native::state_dir(env), PathBuf::from);
    Native::own_folder(&path).map_err(|source| BootError::Home {
        path: path.clone(),
        source,
    })?;
    Ok(path)
}

/// A file's text, none when it is not there.
fn optional(path: &Path) -> Result<Option<String>, BootError> {
    match std::fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(source) => Err(BootError::Read {
            path: path.to_owned(),
            source,
        }),
    }
}

/// `daemon.toml`: where `serve` listens, its link and how long an unused harness runs; an absent
/// file says the defaults.
///
/// # Errors
/// [`BootError::Read`] when the file cannot be read, [`BootError::Config`] when it does not parse.
pub fn daemon_settings(home: &Path) -> Result<DaemonSettings, BootError> {
    let path = home.join("daemon.toml");
    let text = optional(&path)?.unwrap_or_default();
    DaemonSettings::parse(&text).map_err(|source| BootError::Config {
        path,
        source: Box::new(source),
    })
}

/// The person's home by its real path, as the system names it on any platform
/// (`std::env::home_dir`: `HOME`, else the account's record on Unix; the profile folder on
/// Windows); none when it names none. Read once at start.
#[must_use]
pub fn person_home() -> Option<std::sync::Arc<Path>> {
    let home = std::env::home_dir().filter(|home| home.is_absolute())?;
    Some(Native::real(&home).unwrap_or(home).into())
}

/// Where each harness is asked what a session of it would offer before any session
/// (`Boot::learn_in`): `localixd/learn` in the person's cache folder (the system's,
/// `localixd_os::Places::cache_dir`), made empty here. An agent may look
/// through its folder as a session starts; in an empty one it reads nothing of the person's, so
/// no prompt of the system's asks for their photos or music on the daemon's behalf, and no
/// project's own settings or hooks take part. None when `daemon.toml` says
/// `[harnesses] learn = false`, there is no home, the folder cannot be made, or it would be the
/// daemon's own (S2).
#[must_use]
pub fn learn_in(
    settings: &DaemonSettings,
    env: &BTreeMap<String, String>,
    home: &Path,
) -> Option<Learning> {
    if !settings.harnesses.learn.unwrap_or(true) {
        return None;
    }
    let person = Native::real(Path::new(Native::home(env)?)).ok()?;
    let folder = Native::cache_dir(env, &person).join("localixd/learn");
    std::fs::create_dir_all(&folder).ok()?;
    let folder = Native::real(&folder).ok()?;
    let own = Native::real(home).ok()?;
    (!folder.starts_with(&own) && !own.starts_with(&folder)).then(|| Learning {
        folder: folder.to_string_lossy().into_owned(),
        home: person.to_string_lossy().into_owned(),
    })
}

/// The core's start: every harness resolved against this machine.
///
/// # Errors
/// [`BootError`] when a configuration file cannot be read or does not parse, or the sources do
/// not merge.
pub async fn boot(
    home: &Path,
    env: &BTreeMap<String, String>,
    probes: &mut Probes,
) -> Result<Boot, BootError> {
    let Harnesses {
        resolved,
        default_harness,
    } = harnesses_with(home, env, probes).await?;
    Ok(Boot {
        version: env!("CARGO_PKG_VERSION").to_owned(),
        harnesses: resolved.iter().map(entry).collect(),
        default_harness,
        // `daemon.toml`'s, filled in by `serve`, which reads that file once for its listeners too.
        harness_idle_ms: localixd_core::harnesses::IDLE_MS,
        seed: seed(),
        wall_ms: wall_ms(),
        // The shell's own reads, filled in by `serve` once the store and `access.toml` are open.
        access: localixd_core::access::Settings {
            paths: crate::access::paths(),
            ..localixd_core::access::Settings::default()
        },
        facts: BTreeMap::new(),
        // The list as the store keeps it, filled in by `serve` once the store is open.
        listed: Vec::new(),
        learn_in: None,
        // How each harness says its usage, from its definition's `limits`: in its `_meta`, or in
        // its program's answer, which runs with the base environment alone (S3).
        limits: {
            let base = localixd_config::environment::harness_environment(
                env,
                Native::base_environment(),
                &[],
            );
            resolved
                .iter()
                .filter_map(|harness| {
                    let limits = crate::limits::limits(harness.limits.as_ref()?, &base)?;
                    Some((harness.info.id.clone(), limits))
                })
                .collect()
        },
        // What the sessions read by path, from its definition's `unguardedModes` and `subagents`.
        rules: resolved
            .iter()
            .filter_map(|harness| Some((harness.info.id.clone(), crate::rules::rules(harness)?)))
            .collect(),
    })
}

/// The harnesses of every source, resolved against this machine, in their order, and the one
/// `harnesses.toml` names the default (`localixd harnesses` prints them; `boot` starts the core
/// from them).
#[derive(Debug, Clone)]
pub struct Harnesses {
    /// Every harness, as resolving left it.
    pub resolved: Vec<ResolvedHarness>,
    /// The default `harnesses.toml` names, when it names one.
    pub default_harness: Option<localixd_contracts::ids::HarnessId>,
}

/// Every harness resolved against this machine.
///
/// # Errors
/// As [`boot`].
pub async fn harnesses(
    home: &Path,
    env: &BTreeMap<String, String>,
) -> Result<Harnesses, BootError> {
    harnesses_with(home, env, &mut Probes::default()).await
}

/// [`harnesses`], with the versions `probes` kept from earlier checks.
///
/// # Errors
/// As [`boot`].
pub async fn harnesses_with(
    home: &Path,
    env: &BTreeMap<String, String>,
    probes: &mut Probes,
) -> Result<Harnesses, BootError> {
    let home_dir = home.to_path_buf();
    let (config, installed, cache) = tokio::task::spawn_blocking(move || {
        let config_path = home_dir.join("harnesses.toml");
        let config = match optional(&config_path)? {
            Some(text) => UserConfig::parse(&text).map_err(|source| BootError::Config {
                path: config_path,
                source: Box::new(source),
            })?,
            None => UserConfig::default(),
        };
        let installed_path = home_dir.join("harnesses.installed.json");
        let installed = match optional(&installed_path)? {
            Some(text) => Installed::parse(&text).map_err(|source| BootError::Config {
                path: installed_path,
                source: Box::new(source),
            })?,
            None => Installed::default(),
        };
        let cache = crate::registry::read_cache(&home_dir);
        Ok::<_, BootError>((config, installed, cache))
    })
    .await
    .map_err(|error| BootError::Read {
        path: home.to_path_buf(),
        source: std::io::Error::other(error),
    })??;
    // Found already installed here, from the registry's cache and with no network, each with
    // the registry's icon.
    let detected = crate::registry::detected_with_cache(home, env, cache.as_ref()).await;
    // Each known adapter's `limits`, `subagents`, the agent it runs (`bind`) and the copy it
    // carries (`own`), from the built-in data (D1), where its definition has none; the person's
    // entries come after and may change them.
    let adapters = localixd_registry::adapters::built_in();
    // An adapter runs the copy of its agent it carries where this system has builds of it.
    let carried = crate::registry::this_platform().is_some();
    let ignored = localixd_registry::extra::ignored();
    let kept: Vec<_> = installed
        .definitions()
        .iter()
        .filter(|definition| !ignored.iter().any(|id| id == definition.id.as_str()))
        .cloned()
        .collect();
    let installed = localixd_registry::adapters::ruled(&adapters, &kept, carried);
    // And how each signs in in a terminal (`signIn`), from the built-in data likewise.
    let sign_ins = localixd_registry::sign_in::built_in();
    let installed = localixd_registry::sign_in::ruled(&sign_ins, &installed);
    // An agent added before the registry had its icon takes the one fetched since.
    let installed = match cache {
        Some(cache) => cache.fill_icons(installed),
        None => installed,
    };
    let detected = localixd_registry::adapters::ruled(&adapters, &detected, carried);
    let detected = localixd_registry::sign_in::ruled(&sign_ins, &detected);
    let sources = Sources {
        config: &config,
        installed: &installed,
        detected: &detected,
    };
    let merged = merge_definitions(sources)?;
    let machine = machine(&merged, env, probes).await;
    let mut resolved = resolve_harnesses(sources, &machine)?;
    named::verify_executables(&mut resolved, &machine.found, env);
    Ok(Harnesses {
        resolved,
        default_harness: config.default_harness().cloned(),
    })
}

/// The facts resolving reads: the environment, where each command is, what each version call
/// printed (`probes`: asked again only once its command's file changed).
async fn machine(
    definitions: &[localixd_harness::definition::HarnessDefinition],
    env: &BTreeMap<String, String>,
    probes: &mut Probes,
) -> Machine {
    let commands = commands_to_find(definitions);
    let path = env.get("PATH").cloned();
    let found: BTreeMap<String, String> = tokio::task::spawn_blocking(move || {
        let cwd = std::env::current_dir().unwrap_or_else(|_unknown| PathBuf::from("/"));
        commands
            .into_iter()
            .filter_map(|command| {
                let at = localixd_fs::command::find_command(&command, path.as_deref(), &cwd)?;
                Some((command, at.to_string_lossy().into_owned()))
            })
            .collect()
    })
    .await
    .unwrap_or_default();
    let asks = versions_to_ask(definitions, &found).into_iter().collect();
    let versions = probes.versions(asks, path_of(env)).await;
    Machine {
        env: env.clone(),
        home: Native::home(env).map(str::to_owned),
        base: Native::base_environment(),
        found,
        versions,
    }
}

fn path_of(env: &BTreeMap<String, String>) -> &str {
    env.get("PATH").map_or("", String::as_str)
}

/// A resolved harness as the core keeps it: what clients are told, and how to start it when it
/// can run.
pub(crate) fn entry(resolved: &ResolvedHarness) -> HarnessEntry {
    let launch = match resolved.state {
        HarnessState::Ready | HarnessState::Outdated { .. } => Some(Launch {
            argv: resolved
                .argv
                .args()
                .iter()
                .map(|arg| arg.as_str().to_owned())
                .collect(),
            env: resolved.env.clone(),
        }),
        HarnessState::Missing { .. } | HarnessState::Unsupported { .. } => None,
    };
    let summary = HarnessSummary {
        id: resolved.info.id.clone(),
        name: resolved.info.name.as_str().to_owned(),
        description: resolved
            .info
            .description
            .as_ref()
            .map(|text| text.as_str().to_owned()),
        icon: resolved
            .info
            .icon
            .as_ref()
            .map(|icon| icon.as_str().to_owned()),
        state: resolved.state.kind().into(),
        source: resolved.source.map(Into::into),
    };
    HarnessEntry {
        summary,
        launch,
        sessions_dir: resolved.sessions_dir.clone(),
        checked: checked(resolved),
    }
}

/// What decided the harness's state, and whether `harnesses/remove` takes it away, as
/// `_ai.localix/harnesses/list` tells it.
fn checked(resolved: &ResolvedHarness) -> localixd_core::Checked {
    let removable = resolved.removable;
    // Its own interactive command, which a terminal of it runs (`_ai.localix/terminals/open`).
    let terminal = (resolved.terminal.as_ref()).map(|argv| {
        argv.args()
            .iter()
            .map(|arg| arg.as_str().to_owned())
            .collect()
    });
    let sign_in = crate::rules::sign_in(resolved);
    let Some(checked) = &resolved.checked else {
        return localixd_core::Checked {
            removable,
            set_env: resolved.set_env.clone(),
            terminal,
            sign_in,
            ..localixd_core::Checked::default()
        };
    };
    localixd_core::Checked {
        command: Some(checked.command.clone()),
        name: Some(named::command_name(&checked.command)),
        found: checked.found.clone().map(String::from),
        tested: checked.tested.clone().map(String::from),
        install: checked.install.clone().map(String::from),
        upgrade: checked.upgrade.clone().map(String::from),
        url: checked.url.clone().map(String::from),
        removable,
        set_env: resolved.set_env.clone(),
        terminal,
        sign_in,
    }
}

/// The wall clock now, in milliseconds since the Unix epoch: the core's moment zero, taken as
/// boot ends, just before the shell starts its own clock.
fn wall_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |since| {
            u64::try_from(since.as_millis()).unwrap_or(u64::MAX)
        })
}

/// A seed from the system's entropy, without a vendor: std's hasher keys are drawn from it once
/// per process (`RandomState`), and hashing the moment mixes in the time.
fn seed() -> u64 {
    use std::hash::BuildHasher as _;
    let moment = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |since| since.as_nanos());
    std::collections::hash_map::RandomState::new().hash_one(moment)
}
