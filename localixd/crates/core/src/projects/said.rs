//! What the projects say on the wire: the list as each device may read it, the answers to each
//! call, `_ai.localix/projects/changed` and the refusals, so the machine (`projects.rs`) keeps
//! only its state and its steps.

use localixd_contracts::acp::Error;
use localixd_contracts::ext::files::Root;
use localixd_contracts::ext::notifications::{Notify, ProjectsChangedNote};
use localixd_contracts::ext::projects::{
    PINNED_MAX, Project, ProjectsChanged, ProjectsListResult, ProjectsOpenResult,
};
use localixd_contracts::store::ProjectRecord;
use localixd_contracts::time::Timestamp;
use serde_json::json;

use super::PinRefused;
use crate::files::may_read;
use crate::io::FolderRead;
use crate::machine::Caller;
use crate::{ConnId, World};

/// `-32602` for a folder that is not one, by the path as the call named it (S2).
pub(super) fn refused(world: &mut World, from: Caller, asked: &str, read: FolderRead) {
    let error = crate::files::said::work_folder(asked, read).err();
    let error = error.unwrap_or_else(Error::internal_error);
    world.answer(from.conn, from.req, Err(error));
}

/// One record as the list shows it; none for one the wire cannot say (a moment past 9999).
pub(super) fn shown(record: &ProjectRecord) -> Option<Project> {
    let path = &record.path;
    let name = path
        .rsplit(['/', '\\'])
        .find(|part| !part.is_empty())
        .unwrap_or(path);
    Some(Project {
        path: Root::try_from(path.clone()).ok()?,
        name: name.to_owned(),
        pinned: record.pinned.is_some(),
        opened_at: Timestamp::from_unix_millis(record.opened)?,
        repo: record.repo,
    })
}

/// The projects of `records` the connection's device may read, in order.
pub(super) fn visible(world: &World, conn: ConnId, records: &[ProjectRecord]) -> Vec<Project> {
    records
        .iter()
        .filter(|record| may_read(world, conn, &record.path))
        .filter_map(shown)
        .collect()
}

pub(super) fn answer_list(world: &mut World, from: Caller, records: &[ProjectRecord]) {
    let result = ProjectsListResult {
        projects: visible(world, from.conn, records),
        meta: None,
    };
    world.answer_with(from.conn, from.req, &result);
}

/// The project of `root` as the list was kept; `-32603` should it have left the list meanwhile
/// (more than [`PROJECTS_MAX`](localixd_contracts::ext::projects::PROJECTS_MAX) opened since).
pub(super) fn answer_opened(
    world: &mut World,
    from: Caller,
    records: &[ProjectRecord],
    root: &str,
) {
    let project = records.iter().find(|record| record.path == root);
    let Some(project) = project.and_then(shown) else {
        let error = Error::internal_error()
            .data(json!({ "details": "the project left the list as it was kept" }));
        return world.answer(from.conn, from.req, Err(error));
    };
    let result = ProjectsOpenResult {
        project,
        meta: None,
    };
    world.answer_with(from.conn, from.req, &result);
}

/// The project of a folder the daemon made for a client, opened now: answered as it is, never
/// listed, kept or told (`RootKind::Made`).
pub(super) fn answer_made(world: &mut World, from: Caller, root: &str, repo: bool) {
    let record = ProjectRecord {
        path: root.to_owned(),
        pinned: None,
        opened: world.wall_millis(),
        repo,
    };
    answer_opened(world, from, &[record], root);
}

/// `_ai.localix/projects/changed` to every client that said `initialize` (the world sends it
/// only to those that advertised the extension), each with the projects its device may read.
pub(super) fn tell(world: &mut World, records: &[ProjectRecord]) {
    let hearers: Vec<ConnId> = world
        .peers()
        .iter()
        .filter(|(_, peer)| peer.initialized())
        .map(|(conn, _)| conn)
        .collect();
    for conn in hearers {
        let told = ProjectsChanged {
            projects: visible(world, conn, records),
        };
        if let Ok(params) = world.serialized(&told) {
            world.notify(conn, ProjectsChangedNote::NAME, params);
        }
    }
}

/// `-32602` for a pin the list refuses.
pub(super) fn pin_refused(refused: PinRefused, path: &str) -> Error {
    let reason = match refused {
        PinRefused::NotListed => format!("{path} is no project on the list; open it first"),
        PinRefused::Full => format!("at most {PINNED_MAX} projects may be pinned"),
    };
    Error::invalid_params().data(json!({ "reason": reason }))
}
