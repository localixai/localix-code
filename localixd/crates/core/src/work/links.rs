//! A task's links (`resources`) as a device sees and changes them (S1): a file or a branch only
//! with `files.read` on the project's root, a terminal only with `terminals.shell` there. An
//! update adds and takes off only links its device may see, so a link it may not see is never
//! lost by its change; a terminal it adds must be open, reachable by its device and opened in the
//! root or under it. Nothing is made or read on the disk: a link is a reference only.

use localixd_contracts::access::{Capability, DeviceGrant, RefusalReason};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::work::{RESOURCES_MOST, WorkResource, WorkUpdateParams};
use localixd_contracts::ids::TerminalId;
use localixd_contracts::store::WorkRecord;
use localixd_contracts::wire::OpenKind;

use super::change::invalid;
use super::may;
use crate::World;
use crate::access::refusal;

/// What a device needs on the root to see `link`.
fn needs(link: &WorkResource) -> Capability {
    match link {
        WorkResource::File { .. } | WorkResource::GitBranch { .. } => Capability::FilesRead,
        WorkResource::Terminal { .. } => Capability::TerminalsShell,
    }
}

/// Whether `grant` may see `link` in a task of `root`.
pub(super) fn sees(grant: &DeviceGrant, root: &str, link: &WorkResource) -> bool {
    may(grant, needs(link), root)
}

/// The links of `task` that `grant` may see, in their order; none when it may see none.
pub(super) fn shown(
    task: &WorkRecord,
    root: &str,
    grant: &DeviceGrant,
) -> Option<Vec<OpenKind<WorkResource>>> {
    let shown: Vec<OpenKind<WorkResource>> = (task.resources.iter())
        .filter(|link| sees(grant, root, link))
        .map(|link| OpenKind::Known(link.clone()))
        .collect();
    (!shown.is_empty()).then_some(shown)
}

/// The links an update takes off, then the ones it adds (each kept once, in the order added),
/// on `after`; refused for a link the device may not see, a terminal that does not fit, or more
/// than [`RESOURCES_MOST`] in all.
pub(super) fn relinked(
    world: &World,
    grant: &DeviceGrant,
    root: &str,
    after: &mut WorkRecord,
    asked: &WorkUpdateParams,
    terminals: &[(TerminalId, String)],
) -> Result<(), Error> {
    let seen = |link: &WorkResource| {
        let capability = needs(link);
        if may(grant, capability, root) {
            Ok(())
        } else {
            Err(refusal(RefusalReason::NotGranted, Some(capability)))
        }
    };
    for link in asked.remove_resources.iter().flatten() {
        seen(link)?;
        after.resources.retain(|held| held != link);
    }
    for link in asked.add_resources.iter().flatten() {
        seen(link)?;
        if let WorkResource::Terminal { terminal_id } = link {
            let Some((_, cwd)) = terminals.iter().find(|(id, _)| id == terminal_id) else {
                return Err(invalid("no such terminal"));
            };
            if !crate::index::under_folder(cwd, root, world.paths) {
                return Err(invalid("that terminal is in another folder"));
            }
        }
        if !after.resources.contains(link) {
            after.resources.push(link.clone());
        }
    }
    if after.resources.len() > RESOURCES_MOST {
        return Err(invalid(&format!("at most {RESOURCES_MOST} links a task")));
    }
    Ok(())
}
