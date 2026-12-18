//! The work tables (steps 9 to 11, `_ai.localix/work/*`): each project's identity apart from the
//! recent list with its limit on the board, each task with its place on the board, its links and
//! its last steps, and a day's receipts of changes. Read whole at boot; a row the port's types
//! refuse reads as nothing, never as an error (S4, `rows.rs`). One change is written in one
//! transaction with its receipt: both or neither.

mod rows;

use std::collections::BTreeMap;

use localixd_contracts::ext::work::{RESOURCES_MOST, STEPS_KEPT, WorkColumn};
use localixd_contracts::ids::WorkId;
use localixd_contracts::store::{ProjectIdentity, WorkChange, WorkKept, WorkRecord, WorkWrite};
use rusqlite::{Row, Transaction, TransactionBehavior, params};

use self::rows::{actor_row, row_of, stored};
use crate::{Error, SqliteStore};

const PROJECTS: &str = "select id, root, made, doing_limit from project_ids order by id";
const WORK: &str = "select id, project, title, revision, made, updated, archived, session, \
                    harness, board_column, ord, note, worker, blocked, result from work order by id";
const RECEIPTS: &str = "select device, operation, body, answer, kept_until from work_receipts \
                        order by device, operation";
const PROJECT: &str = "insert into project_ids (id, root, made, doing_limit) values (?1, ?2, ?3, \
                       ?4) on conflict (id) do update set doing_limit = ?4";
const SAVE: &str = "insert into work (id, project, title, revision, made, updated, archived, \
                    session, harness, board_column, ord, note, worker, blocked, result) values \
                    (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15) on conflict \
                    (id) do update set title = ?3, revision = ?4, updated = ?6, archived = ?7, \
                    session = ?8, harness = ?9, board_column = ?10, ord = ?11, note = ?12, \
                    worker = ?13, blocked = ?14, result = ?15";
const PLACE: &str = "update work set ord = ?2, revision = ?3, updated = ?4 where id = ?1";
const RECEIPT: &str = "insert or replace into work_receipts (device, operation, body, answer, \
                       kept_until) values (?1, ?2, ?3, ?4, ?5)";
const FORGET: &str = "delete from work_receipts where device = ?1 and operation = ?2";
const DELETE: &str = "delete from work where id = ?1";
const LINKS: &str = "select work, kind, target, branch from work_resources order by work, place";
const UNLINK: &str = "delete from work_resources where work = ?1";
const LINK: &str = "insert into work_resources (work, place, kind, target, branch) values (?1, ?2, \
                    ?3, ?4, ?5)";
const STEPS: &str = "select work, at, by_kind, by_name, device, to_column, text from work_steps \
                     order by work, place";
const UNSTEP: &str = "delete from work_steps where work = ?1";
const STEP: &str = "insert into work_steps (work, place, at, by_kind, by_name, device, to_column, \
                    text) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)";

/// A place in a list as SQLite takes it.
fn place(at: usize) -> i64 {
    i64::try_from(at).unwrap_or(i64::MAX)
}

/// Executes a cached SQL statement in `tx`.
fn exec(
    tx: &Transaction<'_>,
    sql: &'static str,
    params: impl rusqlite::Params,
    op: &'static str,
) -> Result<(), Error> {
    let mut stmt = tx.prepare_cached(sql).map_err(Error::sqlite(op))?;
    stmt.execute(params).map_err(Error::sqlite(op))?;
    Ok(())
}

impl SqliteStore {
    /// Everything kept of the work, read in one deferred WAL snapshot, the damaged rows left out.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the read.
    pub(crate) fn work(&self) -> Result<WorkKept, Error> {
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(Error::sqlite("begin reading work"))?;
        let mut work = Self::rows_in(&tx, WORK, rows::task)?;
        let mut links: BTreeMap<WorkId, Vec<_>> = BTreeMap::new();
        for (task, link) in Self::rows_in(&tx, LINKS, rows::link)? {
            let held = links.entry(task).or_default();
            if held.len() < RESOURCES_MOST {
                held.push(link);
            }
        }
        let mut steps: BTreeMap<WorkId, Vec<_>> = BTreeMap::new();
        for (task, step) in Self::rows_in(&tx, STEPS, rows::step)? {
            steps.entry(task).or_default().push(step);
        }
        for task in &mut work {
            task.resources = links.remove(&task.id).unwrap_or_default();
            let mut kept = steps.remove(&task.id).unwrap_or_default();
            kept.drain(..kept.len().saturating_sub(STEPS_KEPT));
            task.steps = kept;
        }
        let projects = Self::rows_in(&tx, PROJECTS, rows::project)?;
        let receipts = Self::rows_in(&tx, RECEIPTS, rows::receipt)?;
        tx.finish().map_err(Error::sqlite("end reading work"))?;
        Ok(WorkKept {
            projects,
            work,
            receipts,
        })
    }

    /// Reads every row of `sql` inside the current transaction, skipping rows refused by `read`.
    fn rows_in<T>(
        tx: &Transaction<'_>,
        sql: &'static str,
        read: fn(&Row<'_>) -> rusqlite::Result<Option<T>>,
    ) -> Result<Vec<T>, Error> {
        let mut statement = tx.prepare_cached(sql).map_err(Error::sqlite("read work"))?;
        let rows = statement
            .query_map([], read)
            .map_err(Error::sqlite("read work"))?;
        let rows: Vec<Option<T>> = rows
            .collect::<Result<_, _>>()
            .map_err(Error::sqlite("read work"))?;
        Ok(rows.into_iter().flatten().collect())
    }

    /// Keeps one change with its receipt in one transaction: a project identity it made or
    /// changed, the task over what was kept of it (and those renumbered for it) or its deletion,
    /// the receipt, and the receipts that go.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the write; then nothing of it is kept.
    pub(crate) fn save_work(&mut self, write: &WorkWrite) -> Result<(), Error> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(Error::sqlite("begin saving work"))?;
        if let Some(project) = &write.project {
            save_project(&tx, project)?;
        }
        match &write.change {
            WorkChange::Keep { work, renumbered } => {
                keep(&tx, work)?;
                if !renumbered.is_empty() {
                    let mut stmt = tx
                        .prepare_cached(PLACE)
                        .map_err(Error::sqlite("renumber a task"))?;
                    for moved in renumbered {
                        let row = params![
                            moved.id.as_str(),
                            stored(moved.order),
                            stored(moved.revision),
                            stored(moved.updated)
                        ];
                        stmt.execute(row)
                            .map_err(Error::sqlite("renumber a task"))?;
                    }
                }
            }
            WorkChange::Delete(work) => {
                for sql in [UNLINK, UNSTEP, DELETE] {
                    exec(&tx, sql, params![work.id.as_str()], "delete a task")?;
                }
            }
            WorkChange::Project(project) => save_project(&tx, project)?,
        }
        if !write.forget.is_empty() {
            let mut stmt = tx
                .prepare_cached(FORGET)
                .map_err(Error::sqlite("forget a receipt"))?;
            for (device, operation) in &write.forget {
                stmt.execute(params![device.as_str(), operation])
                    .map_err(Error::sqlite("forget a receipt"))?;
            }
        }
        let receipt = &write.receipt;
        let row = params![
            receipt.device.as_str(),
            receipt.operation,
            receipt.body,
            receipt.answer,
            stored(receipt.kept_until),
        ];
        exec(&tx, RECEIPT, row, "save a receipt")?;
        tx.commit().map_err(Error::sqlite("commit work"))
    }
}

/// A project identity, made or kept over what was kept of it with its limit.
fn save_project(tx: &Transaction<'_>, project: &ProjectIdentity) -> Result<(), Error> {
    let row = params![
        project.id.as_str(),
        project.root,
        stored(project.made),
        stored(project.doing_limit.get())
    ];
    exec(tx, PROJECT, row, "save a project id")
}

/// A task kept over what was kept of it, its links and steps written again whole.
fn keep(tx: &Transaction<'_>, work: &WorkRecord) -> Result<(), Error> {
    let id = work.id.as_str();
    exec(
        tx,
        SAVE,
        params![
            id,
            work.project.as_str(),
            work.title,
            stored(work.revision),
            stored(work.made),
            stored(work.updated),
            work.archived.map(stored),
            work.chat.as_ref().map(|chat| chat.session.as_str()),
            work.chat.as_ref().map(|chat| chat.harness.as_str()),
            work.column.name(),
            stored(work.order),
            work.note,
            work.worker.as_ref().map_or("", |worker| worker.as_str()),
            work.blocked,
            work.result,
        ],
        "save a task",
    )?;
    exec(tx, UNLINK, params![id], "take a task's links off")?;
    if !work.resources.is_empty() {
        let mut stmt = tx
            .prepare_cached(LINK)
            .map_err(Error::sqlite("save a task's link"))?;
        for (at, link) in work.resources.iter().enumerate() {
            let (kind, target, branch) = row_of(link);
            stmt.execute(params![id, place(at), kind, target, branch])
                .map_err(Error::sqlite("save a task's link"))?;
        }
    }
    exec(tx, UNSTEP, params![id], "take a task's steps off")?;
    let first = work.steps.len().saturating_sub(STEPS_KEPT);
    if first < work.steps.len() {
        let mut stmt = tx
            .prepare_cached(STEP)
            .map_err(Error::sqlite("save a task's step"))?;
        for (at, step) in work.steps.iter().enumerate().skip(first) {
            let (kind, name) = actor_row(&step.by);
            let row = params![
                id,
                place(at),
                stored(step.at),
                kind,
                name,
                step.device.as_str(),
                step.to.map(WorkColumn::name),
                step.text,
            ];
            stmt.execute(row)
                .map_err(Error::sqlite("save a task's step"))?;
        }
    }
    Ok(())
}
