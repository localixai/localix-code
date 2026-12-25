//! Added registry harnesses (`harnesses.installed.json`) kept at the registry's version during
//! each warm-up (`super::warm`): any installed build whose version folder under `<home>/agents/`
//! differs from the registry's entry is installed anew, checked against its digest, and written in
//! place in `harnesses.installed.json`. The previous version folder is kept alongside the new one
//! during a live upgrade so a session process running from it finishes unharmed; older ones are
//! removed.

use localixd_contracts::ext::harnesses::PreparingKind;
use localixd_contracts::ids::HarnessId;
use localixd_core::{Level, Log};
use localixd_registry::Entry;
use localixd_registry::definition::definition_for;

use super::Warm;
use super::report::Report;
use crate::added::{install_entry, installed_version, read_installed};
use crate::install::Limits;
use crate::platform::this_platform;
use crate::progress::Progress;

/// Upgrades each harness in `harnesses.installed.json` whose unpacked version differs from what
/// `entries` now lists, reporting each as an install step of `report`. Returns whether any
/// harness was upgraded on disk.
pub(super) async fn upgrade_installed(
    given: Warm<'_>,
    entries: &[Entry],
    report: &mut Report<'_>,
) -> bool {
    let Warm { home, env, log, .. } = given;
    let Ok(installed) = read_installed(home) else {
        return false;
    };
    let root = home.join("agents");
    let folder = root.to_string_lossy();
    let platform = this_platform();
    let mut jobs: Vec<(HarnessId, String, &Entry, usize)> = Vec::new();
    for definition in installed.definitions() {
        let Some(at) = installed_version(home, definition) else {
            continue;
        };
        let Some(entry) = entries
            .iter()
            .find(|candidate| candidate.id == definition.id.as_str())
        else {
            continue;
        };
        if at == entry.version.as_str() {
            continue;
        }
        if definition_for(entry, platform, crate::platform::paths(), &folder).is_err() {
            continue;
        }
        let step = report.add(
            PreparingKind::Install,
            Some(definition.id.clone()),
            Some(entry.name.clone()),
            Some(entry.version.as_str().to_owned()),
        );
        jobs.push((definition.id.clone(), at.to_owned(), entry, step));
    }
    let mut upgraded = false;
    for (id, prior, entry, step) in jobs {
        report.run(step).await;
        let progress = Progress::none();
        let keep = [prior.as_str()];
        let installing = install_entry(home, entry, env, Limits::default(), &progress, &keep);
        let ended = report
            .counted(step, &progress, Box::pin(installing))
            .await
            .map(drop)
            .map_err(|error| error.to_string());
        if ended.is_ok() {
            upgraded = true;
        }
        let said = match &ended {
            Ok(()) => Log::new(Level::Info, "harness.upgraded"),
            Err(why) => Log::new(Level::Warn, "harness.not_upgraded").with("error", why),
        };
        log.write(
            &said
                .with("harness", id.as_str())
                .with("from", &prior)
                .with("version", entry.version.as_str()),
        );
        report.end(step, ended).await;
    }
    upgraded
}
