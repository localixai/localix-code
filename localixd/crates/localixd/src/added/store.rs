//! Reading, writing and installing registry-added builds in `harnesses.installed.json` and
//! `<home>/agents/<id>/<version>`, shared by `localixd harness add | remove` and the warm-up's
//! automatic upgrades (`crate::warm`).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use localixd_config::icon::check_icon;
use localixd_config::json::Installed;
use localixd_harness::definition::{HarnessDefinition, Icon};
use localixd_registry::Entry;
use localixd_registry::definition::{InstallPlan, definition_for};

use super::{AddError, npm};
use crate::install::{Limits, install_binary};
use crate::progress::Progress;
use crate::registry::{Source, fetch_icon, this_platform};

fn installed_path(home: &Path) -> PathBuf {
    home.join("harnesses.installed.json")
}

pub(super) fn agents(home: &Path) -> PathBuf {
    home.join("agents")
}

/// `harnesses.installed.json`, the agents added from the registry; none when it is absent.
///
/// # Errors
/// [`AddError::Installed`] when it cannot be read or does not parse.
pub(crate) fn read_installed(home: &Path) -> Result<Installed, AddError> {
    let path = installed_path(home);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(Installed::default());
        }
        Err(source) => {
            return Err(AddError::Installed {
                path,
                source: Box::new(source),
            });
        }
    };
    Installed::parse(&text).map_err(|source| AddError::Installed {
        path,
        source: Box::new(source),
    })
}

pub(super) fn write_installed(
    home: &Path,
    definitions: Vec<HarnessDefinition>,
) -> Result<(), AddError> {
    let path = installed_path(home);
    let failed = |source: Box<dyn std::error::Error + Send + Sync>| AddError::Installed {
        path: path.clone(),
        source,
    };
    let text = Installed::new(definitions)
        .and_then(|installed| installed.print())
        .map_err(|error| failed(Box::new(error)))?;
    localixd_fs::builds::replace_private(&path, text.as_bytes())
        .map_err(|error| failed(Box::new(error)))
}

/// The version folder under `<home>/agents/<id>/` that `definition`'s command runs from; none
/// when its `argv` names no path there.
pub(crate) fn installed_version<'a>(
    home: &Path,
    definition: &'a HarnessDefinition,
) -> Option<&'a str> {
    let folder = agents(home).join(definition.id.as_str());
    definition.argv.args().iter().find_map(|arg| {
        let inner = Path::new(arg.as_str()).strip_prefix(&folder).ok()?;
        let std::path::Component::Normal(version) = inner.components().next()? else {
            return None;
        };
        version.to_str()
    })
}

/// Removes the builds of `id` other than `keep` (version folders), or all of them when `keep` is
/// empty.
pub(super) fn prune_builds(agents: &Path, id: &str, keep: &[&str]) {
    let dir = agents.join(id);
    for version in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
        let name = version.file_name();
        let kept = name.to_str().is_some_and(|version| keep.contains(&version));
        if !kept {
            localixd_fs::builds::remove_all(&version.path());
        }
    }
    if keep.is_empty() {
        localixd_fs::builds::remove_all(&dir);
    }
}

/// The registry's icon, kept only when it is a plain SVG drawing (S5).
async fn icon_of(source: &Source, entry: &Entry, notes: &mut Vec<String>) -> Option<Icon> {
    let (icon, note) = fetch_icon(source, entry).await;
    notes.extend(note);
    let icon = icon?;
    if let Err(problem) = check_icon(&icon) {
        notes.push(format!("its icon {problem}, so it is not kept"));
        return None;
    }
    Icon::try_from(icon).ok()
}

/// `definition` written into the installed file in place of any of its id.
fn keep(home: &Path, installed: &Installed, definition: HarnessDefinition) -> Result<(), AddError> {
    let mut kept: Vec<HarnessDefinition> = installed
        .definitions()
        .iter()
        .filter(|each| each.id != definition.id)
        .cloned()
        .collect();
    kept.push(definition);
    write_installed(home, kept)
}

/// Installs `entry` into `<home>/agents/<id>/<version>` and records its definition in
/// `harnesses.installed.json`, keeping any version folders named in `keep_versions` beside the
/// newly installed one.
pub(crate) async fn install_entry(
    home: &Path,
    entry: &Entry,
    env: &BTreeMap<String, String>,
    limits: Limits,
    progress: &Progress,
    keep_versions: &[&str],
) -> Result<(&'static str, HarnessDefinition, Vec<String>), AddError> {
    let source = Source::from_env(env);
    let root = agents(home);
    let folder = root.to_string_lossy();
    let plan = definition_for(entry, this_platform(), crate::access::paths(), &folder)
        .map_err(|error| AddError::Refused(error.to_string()))?;
    let kind = plan.kind();
    let mut notes = plan.notes().to_vec();
    let build = match plan {
        InstallPlan::Binary(build) => *build,
        InstallPlan::Npm { package, .. } => {
            let found = npm::npm_build(entry, &package, &source, env, &folder);
            let label = format!("Finding {} {} on npm", entry.name, entry.version.as_str());
            progress.step(label, found).await?
        }
    };
    notes.extend(build.notes.iter().cloned());
    let mut definition = install_binary(&build, &source.client, limits, env, progress).await?;
    let installed = read_installed(home)?;
    let prior_icon = installed
        .definitions()
        .iter()
        .find(|each| each.id == definition.id)
        .and_then(|each| each.icon.clone());
    let icon = progress.step("Fetching its icon", async {
        Ok::<_, AddError>(icon_of(&source, entry, &mut notes).await)
    });
    definition.icon = icon.await?.or(prior_icon);
    keep(home, &installed, definition.clone())?;
    let version = Path::new(&build.dir)
        .file_name()
        .map(|name| name.to_string_lossy().into_owned());
    let mut kept: Vec<&str> = keep_versions.to_vec();
    if let Some(version) = version.as_deref() {
        kept.push(version);
    }
    prune_builds(&root, &entry.id, &kept);
    Ok((kind, definition, notes))
}
