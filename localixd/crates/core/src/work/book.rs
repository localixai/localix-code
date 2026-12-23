//! The work as the store kept it, and nothing else: read whole at boot (bounded by `ext::work`'s
//! limits), changed only by a write the store said it kept (`apply`), so what a client reads is
//! never a change that may yet be taken back. A row that does not parse (a title out of bounds,
//! a task of no known project) reads as nothing (S4). A task is said as a device may see it: its
//! chat only to one that may list that chat's harness in the root (S1).

use std::collections::BTreeMap;

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ext::files::Root;
use localixd_contracts::ext::work::{
    DoingLimit, Revision, WORK_PAGE_MAX, WorkEntry, WorkGone, WorkNote, WorkOrder, WorkProject,
    WorkStepEntry, WorkTitle, WorkWords,
};
use localixd_contracts::ids::{DeviceId, ProjectId, SessionId, WorkId};
use localixd_contracts::store::{
    ProjectIdentity, Receipt, TaskStep, WorkChange, WorkKept, WorkRecord, WorkWrite,
};
use localixd_contracts::time::Timestamp;
use localixd_contracts::wire::{Open, OpenKind};

/// Every project identity, task and receipt the store kept.
#[derive(Debug, Default)]
pub(super) struct Book {
    pub(super) projects: BTreeMap<ProjectId, ProjectIdentity>,
    pub(super) roots: BTreeMap<String, ProjectId>,
    pub(super) work: BTreeMap<WorkId, WorkRecord>,
    pub(super) chats: BTreeMap<SessionId, WorkId>,
    pub(super) receipts: BTreeMap<(DeviceId, String), Receipt>,
}

impl Book {
    /// The book over what the store kept.
    pub(super) fn new(kept: WorkKept) -> Self {
        let mut book = Self::default();
        for project in kept.projects {
            book.roots.insert(project.root.clone(), project.id.clone());
            book.projects.insert(project.id.clone(), project);
        }
        for task in kept.work {
            let known = book.projects.contains_key(&task.project);
            if known && WorkTitle::try_from(task.title.clone()).is_ok() {
                book.put(task);
            }
        }
        for receipt in kept.receipts {
            let key = (receipt.device.clone(), receipt.operation.clone());
            book.receipts.insert(key, receipt);
        }
        book
    }

    /// Takes a write the store kept: its project, its task or the task's deletion, its receipt,
    /// the receipts it forgot.
    pub(super) fn apply(&mut self, write: &WorkWrite) {
        if let Some(project) = &write.project {
            self.roots.insert(project.root.clone(), project.id.clone());
            self.projects.insert(project.id.clone(), project.clone());
        }
        match &write.change {
            WorkChange::Keep { work, renumbered } => {
                self.put(work.clone());
                for moved in renumbered {
                    self.put(moved.clone());
                }
            }
            WorkChange::Delete(work) => {
                if let Some(chat) = (self.work.remove(&work.id)).and_then(|task| task.chat) {
                    self.chats.remove(&chat.session);
                }
            }
            WorkChange::Project(project) => {
                self.roots.insert(project.root.clone(), project.id.clone());
                self.projects.insert(project.id.clone(), project.clone());
            }
        }
        for key in &write.forget {
            self.receipts.remove(key);
        }
        let receipt = &write.receipt;
        let key = (receipt.device.clone(), receipt.operation.clone());
        self.receipts.insert(key, receipt.clone());
    }

    /// Keeps `task` over what was kept of it, its chat with it.
    fn put(&mut self, task: WorkRecord) {
        if let Some(chat) = self
            .work
            .get(&task.id)
            .and_then(|before| before.chat.as_ref())
        {
            self.chats.remove(&chat.session);
        }
        if let Some(chat) = &task.chat {
            self.chats.insert(chat.session.clone(), task.id.clone());
        }
        self.work.insert(task.id.clone(), task);
    }

    /// The root of a project.
    pub(super) fn root(&self, project: &ProjectId) -> Option<&str> {
        self.projects.get(project).map(|known| known.root.as_str())
    }

    /// How many tasks a project holds, archived ones included.
    pub(super) fn count(&self, project: &ProjectId) -> usize {
        self.work
            .values()
            .filter(|task| &task.project == project)
            .count()
    }

    /// A task as `grant` may see it; none for one that cannot be said (a moment past what the
    /// wire writes, a row damaged).
    pub(super) fn entry(&self, task: &WorkRecord, grant: &DeviceGrant) -> Option<WorkEntry> {
        Self::said(task, self.root(&task.project)?, grant)
    }

    /// The same, for a task in `root`: one whose project the store has not kept yet too.
    pub(super) fn said(task: &WorkRecord, root: &str, grant: &DeviceGrant) -> Option<WorkEntry> {
        let session_id = (task.chat.as_ref())
            .filter(|chat| crate::access::may_list(grant, Some(root), &chat.harness))
            .map(|chat| chat.session.clone());
        Some(WorkEntry {
            work_id: task.id.clone(),
            project_id: task.project.clone(),
            root: Root::try_from(root.to_owned()).ok()?,
            title: WorkTitle::try_from(task.title.clone()).ok()?,
            revision: Revision::new(task.revision).ok()?,
            created_at: Timestamp::from_unix_millis(task.made)?,
            updated_at: Timestamp::from_unix_millis(task.updated)?,
            archived_at: match task.archived {
                Some(at) => Some(Timestamp::from_unix_millis(at)?),
                None => None,
            },
            session_id,
            resources: super::links::shown(task, root, grant),
            column: Open::Known(task.column),
            order: WorkOrder::new(task.order).ok()?,
            note: words(&task.note).and_then(|note| WorkNote::try_from(note).ok()),
            worker: task.worker.clone(),
            blocked: words(&task.blocked).and_then(|why| WorkWords::try_from(why).ok()),
            result: words(&task.result).and_then(|what| WorkWords::try_from(what).ok()),
            steps: Some(task.steps.iter().filter_map(step).collect::<Vec<_>>())
                .filter(|steps| !steps.is_empty()),
        })
    }

    /// A project as the board reads it; none for one that cannot be said.
    pub(super) fn said_project(project: &ProjectIdentity) -> Option<WorkProject> {
        Some(WorkProject {
            project_id: project.id.clone(),
            root: Root::try_from(project.root.clone()).ok()?,
            doing_limit: project.doing_limit,
        })
    }

    /// A project's limit; the default for one with no identity yet.
    pub(super) fn doing_limit(&self, project: Option<&ProjectId>) -> DoingLimit {
        (project.and_then(|id| self.projects.get(id))).map_or(
            DoingLimit::constant::<{ localixd_contracts::ext::work::DOING_LIMIT_DEFAULT }>(),
            |project| project.doing_limit,
        )
    }

    /// A task deleted as a client is told it: its id, project, root and the revision it went at.
    pub(super) fn gone(task: &WorkRecord, root: &str) -> Option<WorkGone> {
        Some(WorkGone {
            work_id: task.id.clone(),
            project_id: task.project.clone(),
            root: Root::try_from(root.to_owned()).ok()?,
            revision: Revision::new(task.revision).ok()?,
        })
    }

    /// One page of a project's tasks, archived or not, the last changed first, after `page`; and
    /// the next page's mark when more follow. A mark that does not parse starts at the end, so a
    /// client is never given again what it has.
    pub(super) fn page(
        &self,
        project: &ProjectId,
        archived: bool,
        page: Option<&str>,
        grant: &DeviceGrant,
    ) -> (Vec<WorkEntry>, Option<String>) {
        let mut tasks: Vec<&WorkRecord> = (self.work.values())
            .filter(|task| &task.project == project && task.archived.is_some() == archived)
            .collect();
        tasks.sort_by(|a, b| b.updated.cmp(&a.updated).then_with(|| a.id.cmp(&b.id)));
        // The order is the last changed first, then by id: the page starts past the mark's task.
        let start = page.map_or(0, |page| {
            parse_page(page).map_or(tasks.len(), |(updated, id)| {
                (tasks.iter())
                    .position(|task| {
                        task.updated < updated
                            || (task.updated == updated && task.id.as_str() > id.as_str())
                    })
                    .unwrap_or(tasks.len())
            })
        });
        let shown: Vec<&WorkRecord> = tasks
            .iter()
            .skip(start)
            .take(WORK_PAGE_MAX)
            .copied()
            .collect();
        let next = (start + shown.len() < tasks.len())
            .then(|| {
                shown
                    .last()
                    .map(|last| format!("{}:{}", last.updated, last.id.as_str()))
            })
            .flatten();
        let entries = shown
            .iter()
            .filter_map(|task| self.entry(task, grant))
            .collect();
        (entries, next)
    }
}

/// A text the store keeps empty for none, as the wire says it: absent when empty.
fn words(text: &str) -> Option<String> {
    (!text.is_empty()).then(|| text.to_owned())
}

/// A step as the wire says it; none for one that cannot be said.
fn step(step: &TaskStep) -> Option<WorkStepEntry> {
    Some(WorkStepEntry {
        at: Timestamp::from_unix_millis(step.at)?,
        by: OpenKind::Known(step.by.clone()),
        device: step.device.clone(),
        to: step.to.map(Open::Known),
        text: match &step.text {
            Some(text) => Some(WorkWords::try_from(text.clone()).ok()?),
            None => None,
        },
    })
}

/// A page's mark: `<updated>:<work id>` of the last task the page before held.
fn parse_page(page: &str) -> Option<(u64, String)> {
    let (updated, id) = page.split_once(':')?;
    Some((updated.parse().ok()?, id.to_owned()))
}
