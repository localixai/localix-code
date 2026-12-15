//! The work's rows as the port's types: a project identity, a task, a link, a step, a receipt.
//! A row the port's types refuse (an id or a device that does not parse, a negative number, a
//! column or an actor no build knows) reads as nothing, never as an error (S4).

use localixd_contracts::ext::work::{
    BranchName, DoingLimit, WorkActor, WorkColumn, WorkPath, WorkResource, WorkerName,
};
use localixd_contracts::ids::{DeviceId, HarnessId, ProjectId, SessionId, TerminalId, WorkId};
use localixd_contracts::store::{Chat, ProjectIdentity, Receipt, TaskStep, WorkRecord};
use rusqlite::Row;

/// A stored number as the port's: none when negative (damaged by hand).
pub(super) fn whole(value: i64) -> Option<u64> {
    u64::try_from(value).ok()
}

/// A stored moment, revision or place as SQLite takes it; past `i64::MAX` it stays there.
pub(super) fn stored(value: u64) -> i64 {
    i64::try_from(value).unwrap_or(i64::MAX)
}

pub(super) fn project(row: &Row<'_>) -> rusqlite::Result<Option<ProjectIdentity>> {
    let (id, root, made): (String, String, i64) = (row.get(0)?, row.get(1)?, row.get(2)?);
    let limit: i64 = row.get(3)?;
    let doing_limit = whole(limit).and_then(|limit| DoingLimit::new(limit).ok());
    Ok((!id.is_empty() && !root.is_empty())
        .then(|| whole(made).zip(doing_limit))
        .flatten()
        .map(|(made, doing_limit)| ProjectIdentity {
            id: ProjectId::new(id),
            root,
            made,
            doing_limit,
        }))
}

/// A task's chat: both its session and harness, or neither; anything else is damaged.
fn chat(session: Option<String>, harness: Option<String>) -> Result<Option<Chat>, ()> {
    match (session, harness.map(HarnessId::try_from)) {
        (Some(session), Some(Ok(harness))) => Ok(Some(Chat {
            session: SessionId::new(session),
            harness,
        })),
        (None, None) => Ok(None),
        _ => Err(()),
    }
}

pub(super) fn task(row: &Row<'_>) -> rusqlite::Result<Option<WorkRecord>> {
    let (id, project, title): (String, String, String) = (row.get(0)?, row.get(1)?, row.get(2)?);
    let (archived, session): (Option<i64>, Option<String>) = (row.get(6)?, row.get(7)?);
    let Ok(chat) = chat(session, row.get(8)?) else {
        return Ok(None);
    };
    let numbers = (whole(row.get(3)?), whole(row.get(4)?), whole(row.get(5)?));
    let (Some(revision), Some(made), Some(updated)) = numbers else {
        return Ok(None);
    };
    let archived = match archived.map(whole) {
        Some(None) => return Ok(None),
        Some(Some(at)) => Some(at),
        None => None,
    };
    let column: String = row.get(9)?;
    let (Some(column), Some(order)) = (WorkColumn::parse(&column), whole(row.get(10)?)) else {
        return Ok(None);
    };
    let (note, worker, blocked, result): (String, String, String, String) =
        (row.get(11)?, row.get(12)?, row.get(13)?, row.get(14)?);
    let worker = match worker.as_str() {
        "" => None,
        _ => match WorkerName::try_from(worker) {
            Ok(name) => Some(name),
            Err(_) => return Ok(None),
        },
    };
    Ok((!id.is_empty() && revision > 0).then(|| WorkRecord {
        id: WorkId::new(id),
        project: ProjectId::new(project),
        title,
        revision,
        made,
        updated,
        archived,
        chat,
        resources: Vec::new(),
        column,
        order,
        note,
        worker,
        blocked,
        result,
        steps: Vec::new(),
    }))
}

/// A link's row: its task and the link; a row that does not parse reads as nothing (S4).
pub(super) fn link(row: &Row<'_>) -> rusqlite::Result<Option<(WorkId, WorkResource)>> {
    let (work, kind, target, branch): (String, String, String, String) =
        (row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?);
    let link = match kind.as_str() {
        "file" => WorkPath::try_from(target)
            .ok()
            .map(|path| WorkResource::File { path }),
        "gitBranch" => {
            let repo_path = match target.as_str() {
                "" => Some(None),
                _ => WorkPath::try_from(target).ok().map(Some),
            };
            repo_path
                .zip(BranchName::try_from(branch).ok())
                .map(|(repo_path, branch)| WorkResource::GitBranch { repo_path, branch })
        }
        "terminal" => (!target.is_empty()).then(|| WorkResource::Terminal {
            terminal_id: TerminalId::new(target),
        }),
        _ => None,
    };
    Ok(link.map(|link| (WorkId::new(work), link)))
}

/// A link as its row holds it: kind, target and branch.
pub(super) fn row_of(link: &WorkResource) -> (&'static str, &str, &str) {
    match link {
        WorkResource::File { path } => ("file", path.as_str(), ""),
        WorkResource::GitBranch { repo_path, branch } => (
            "gitBranch",
            repo_path.as_ref().map_or("", WorkPath::as_str),
            branch.as_str(),
        ),
        WorkResource::Terminal { terminal_id } => ("terminal", terminal_id.as_str(), ""),
    }
}

/// An actor as its row holds it: kind and name.
pub(super) fn actor_row(by: &WorkActor) -> (&'static str, &str) {
    match by {
        WorkActor::Person => ("person", ""),
        WorkActor::Agent => ("agent", ""),
        WorkActor::Worker { name } => ("worker", name.as_str()),
    }
}

fn actor(kind: &str, name: String) -> Option<WorkActor> {
    match kind {
        "person" => Some(WorkActor::Person),
        "agent" => Some(WorkActor::Agent),
        "worker" => WorkerName::try_from(name)
            .ok()
            .map(|name| WorkActor::Worker { name }),
        _ => None,
    }
}

/// A step's row: its task and the step; a row that does not parse reads as nothing (S4).
pub(super) fn step(row: &Row<'_>) -> rusqlite::Result<Option<(WorkId, TaskStep)>> {
    let (work, at, kind, name): (String, i64, String, String) =
        (row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?);
    let (device, to, text): (String, Option<String>, Option<String>) =
        (row.get(4)?, row.get(5)?, row.get(6)?);
    let to = match to.as_deref().map(WorkColumn::parse) {
        Some(None) => return Ok(None),
        Some(Some(column)) => Some(column),
        None => None,
    };
    let parts = (
        whole(at),
        actor(&kind, name),
        DeviceId::try_from(device).ok(),
    );
    let (Some(at), Some(by), Some(device)) = parts else {
        return Ok(None);
    };
    Ok(Some((
        WorkId::new(work),
        TaskStep {
            at,
            by,
            device,
            to,
            text,
        },
    )))
}

pub(super) fn receipt(row: &Row<'_>) -> rusqlite::Result<Option<Receipt>> {
    let device: String = row.get(0)?;
    let kept_until: i64 = row.get(4)?;
    DeviceId::try_from(device)
        .ok()
        .zip(whole(kept_until))
        .map(|(device, kept_until)| -> rusqlite::Result<Receipt> {
            Ok(Receipt {
                device,
                operation: row.get(1)?,
                body: row.get(2)?,
                answer: row.get(3)?,
                kept_until,
            })
        })
        .transpose()
}
