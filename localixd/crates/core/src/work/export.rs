//! A project's work, or one task, given whole for a client to save (`work/export`): each task as
//! the device may see it (S1: only with `sessions.read` on the root; its chat and links as its
//! grant lets), archived ones too, a page at a time in the order the tasks were made. A page's
//! mark carries the work's cursor at the export's first page: a change to the project after it,
//! or to the grants, answers the next page with `reset`, so the pages of one export are of one
//! state of the work, never a mix. Nothing is read or written on the disk.

use localixd_contracts::access::{Capability, RefusalReason};
use localixd_contracts::ext::files::Root;
use localixd_contracts::ext::work::{
    ExportFormat, WORK_EXPORT_FORMAT, WORK_PAGE_MAX, WorkEntry, WorkExportResult,
};
use localixd_contracts::ids::{ProjectId, WorkId};
use localixd_contracts::store::WorkRecord;
use localixd_contracts::stream::Cursor;
use localixd_contracts::wire::True;

use super::change::invalid;
use super::read::grant_of;
use super::{Work, reads};
use crate::World;
use crate::access::refusal;
use crate::machine::Caller;

/// A page's mark: the work's cursor at the export's first page, and the next task's place.
fn mark(cursor: &Cursor, at: usize) -> String {
    format!("{}~{at}", String::from(cursor.clone()))
}

fn parse(page: &str) -> Option<(Cursor, usize)> {
    let (cursor, at) = page.rsplit_once('~')?;
    Some((Cursor::try_from(cursor.to_owned()).ok()?, at.parse().ok()?))
}

fn answer(project: &ProjectId, root: &str, work: Vec<WorkEntry>) -> Option<WorkExportResult> {
    Some(WorkExportResult {
        format: ExportFormat::constant::<WORK_EXPORT_FORMAT>(),
        project_id: project.clone(),
        root: Root::try_from(root.to_owned()).ok()?,
        work,
        next_page: None,
        reset: None,
        meta: None,
    })
}

impl Work {
    /// One page of a project's export.
    pub(super) fn export(
        &mut self,
        world: &mut World,
        from: Caller,
        project: &ProjectId,
        page: Option<&str>,
    ) {
        let Some(grant) = grant_of(world, from) else {
            return;
        };
        let Some(root) = self.book.root(project).map(str::to_owned) else {
            return world.answer(from.conn, from.req, Err(invalid("no such project")));
        };
        if !reads(&grant, &root) {
            let error = refusal(RefusalReason::NotGranted, Some(Capability::SessionsRead));
            return world.answer(from.conn, from.req, Err(error));
        }
        let (cursor, start) = match page.map(parse) {
            None => (self.log(world).cursor(), 0),
            Some(Some(found)) => found,
            Some(None) => return world.answer(from.conn, from.req, Err(invalid("no such page"))),
        };
        let Some(mut page) = answer(project, &root, Vec::new()) else {
            return world.answer(
                from.conn,
                from.req,
                Err(invalid("the project cannot be said")),
            );
        };
        let changed = self.log(world).since(&cursor, |at| at == root);
        if start > 0 && !changed.is_some_and(|seen| seen.is_empty()) {
            page.reset = Some(True);
            return world.answer_with(from.conn, from.req, &page);
        }
        let mut tasks: Vec<&WorkRecord> = (self.book.work.values())
            .filter(|task| &task.project == project)
            .collect();
        tasks.sort_by(|a, b| a.made.cmp(&b.made).then_with(|| a.id.cmp(&b.id)));
        page.work = (tasks.iter().skip(start).take(WORK_PAGE_MAX))
            .filter_map(|task| self.book.entry(task, &grant))
            .collect();
        let next = start.saturating_add(WORK_PAGE_MAX);
        page.next_page = (next < tasks.len()).then(|| mark(&cursor, next));
        world.answer_with(from.conn, from.req, &page);
    }

    /// One task's export, or none to a device that may not read it.
    pub(super) fn export_one(&self, world: &mut World, from: Caller, id: &WorkId) {
        let Some(grant) = grant_of(world, from) else {
            return;
        };
        let found = (self.book.work.get(id)).and_then(|task| {
            let root = self.book.root(&task.project)?;
            let work = reads(&grant, root)
                .then(|| self.book.entry(task, &grant))
                .flatten()?;
            answer(&task.project, root, vec![work])
        });
        match found {
            Some(page) => world.answer_with(from.conn, from.req, &page),
            None => world.answer(from.conn, from.req, Err(invalid("no such task"))),
        }
    }
}
