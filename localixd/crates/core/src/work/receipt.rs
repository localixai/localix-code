//! A change's receipt: what one device's operation was and what it was answered, kept with the
//! change in one transaction for a day, so the same operation sent again (its answer lost) is
//! answered as the first time and never done twice. The answer is the task as the store kept it,
//! or the task gone; a task's chat in it is shown only as the grant now lets (S1).

use localixd_contracts::access::{Capability, DeviceGrant, RefusalReason};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::work::{
    RECEIPT_KEEP_MS, RECEIPTS_PER_DEVICE_MAX, WorkDeleteResult, WorkLimitResult, WorkResult,
};
use localixd_contracts::ids::DeviceId;
use localixd_contracts::store::{ProjectIdentity, Receipt, WorkChange, WorkRecord, WorkWrite};
use localixd_contracts::wire::OpenKind;
use serde_json::Value;

use super::book::Book;
use super::change::invalid;
use super::{Work, may};
use crate::World;
use crate::access::refusal;

/// Whether a change keeps its task or deletes it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Does {
    Keep,
    Delete,
}

/// A task after its change, ready to be written: what it is, the project it made, its root, and
/// the tasks of its column renumbered for it.
pub(super) struct Step<'a> {
    pub(super) task: WorkRecord,
    pub(super) made: Option<ProjectIdentity>,
    pub(super) root: &'a str,
    pub(super) does: Does,
    pub(super) renumbered: Vec<WorkRecord>,
}

/// What a receipt keeps: the answer its operation was given, by its kind.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(tag = "kind", content = "answer", rename_all = "camelCase")]
pub(super) enum Answered {
    /// The task after a create or an update.
    Task(Box<WorkResult>),
    /// The task a delete took away.
    Gone(WorkDeleteResult),
    /// The project after a limit set.
    Project(WorkLimitResult),
}

/// `-32603` for what the work cannot say of itself: a fault, never a quiet default.
pub(super) fn internal(details: &str) -> Error {
    Error::internal_error().data(serde_json::json!({ "details": details }))
}

/// An answer as the wire carries it.
fn said(answer: &impl serde::Serialize) -> Result<Value, Error> {
    serde_json::to_value(answer).map_err(|_unsaid| internal("the receipt cannot be said"))
}

/// What a check gives: the write to make, or the answer it was answered with here.
pub(super) type Checked = Result<Result<WorkWrite, Value>, Error>;

impl Work {
    /// The answer a receipt holds for this device's operation sent again: as the first time,
    /// its chat shown only as the grant now lets; a refusal for other params; none for a new one.
    pub(super) fn again(
        &self,
        grant: &DeviceGrant,
        operation: &str,
        body: &str,
        now: u64,
    ) -> Option<Result<Value, Error>> {
        let receipt = self
            .book
            .receipts
            .get(&(grant.device.clone(), operation.to_owned()))?;
        if receipt.kept_until <= now {
            return None;
        }
        if receipt.body != body {
            return Some(Err(invalid("this operationId was used for other params")));
        }
        let Ok(answered) = serde_json::from_str::<Answered>(&receipt.answer) else {
            return Some(Err(internal("the receipt cannot be read")));
        };
        let mut answer = match answered {
            Answered::Task(answer) => *answer,
            Answered::Project(limit) => {
                // A project's limit: said again to a device that may still read the project.
                if !may(grant, Capability::SessionsRead, limit.project.root.as_str()) {
                    let refused =
                        refusal(RefusalReason::NotGranted, Some(Capability::SessionsRead));
                    return Some(Err(refused));
                }
                return Some(said(&limit));
            }
            Answered::Gone(gone) => {
                // The task is gone: the grant on its root is checked here, as nothing else can.
                let root = gone.deleted.root.as_str();
                for capability in [Capability::SessionsRead, Capability::SessionsDelete] {
                    if !may(grant, capability, root) {
                        return Some(Err(refusal(RefusalReason::NotGranted, Some(capability))));
                    }
                }
                return Some(said(&gone));
            }
        };
        let task = self.book.work.get(&answer.work.work_id);
        let chat = task.and_then(|task| task.chat.as_ref());
        let shown = chat.is_some_and(|chat| {
            crate::index::may_list(grant, Some(answer.work.root.as_str()), &chat.harness)
        });
        if !shown {
            answer.work.session_id = None;
        }
        // Its links too: only those the grant now lets it see.
        let root = answer.work.root.as_str().to_owned();
        if let Some(links) = answer.work.resources.as_mut() {
            links.retain(|link| match link {
                OpenKind::Known(link) => super::links::sees(grant, &root, link),
                OpenKind::Unknown(_) => false,
            });
        }
        if answer.work.resources.as_ref().is_some_and(Vec::is_empty) {
            answer.work.resources = None;
        }
        Some(said(&answer))
    }

    /// The write of a task after its change, with the receipt of the operation that made it and
    /// the receipts that go with it: past their day, then the device's oldest past its bound.
    pub(super) fn written(
        &self,
        grant: &DeviceGrant,
        operation: &str,
        body: String,
        now: u64,
        step: Step<'_>,
    ) -> Checked {
        let unsaid = || internal("the task cannot be said");
        let answer = match step.does {
            Does::Keep => {
                let work = Book::said(&step.task, step.root, grant).ok_or_else(unsaid)?;
                Answered::Task(Box::new(WorkResult { work, meta: None }))
            }
            Does::Delete => {
                let deleted = Book::gone(&step.task, step.root).ok_or_else(unsaid)?;
                Answered::Gone(WorkDeleteResult {
                    deleted,
                    meta: None,
                })
            }
        };
        let change = match step.does {
            Does::Keep => WorkChange::Keep {
                work: step.task,
                renumbered: step.renumbered,
            },
            Does::Delete => WorkChange::Delete(step.task),
        };
        let receipt = (grant, operation, body, now);
        self.receipted(receipt, &answer, step.made, change).map(Ok)
    }

    /// The write of a change with its receipt (by `grant`'s device, its operation, its params'
    /// body, now) answering `answer`, and the receipts that go with it: past their day, then the
    /// device's oldest past its bound.
    pub(super) fn receipted(
        &self,
        (grant, operation, body, now): (&DeviceGrant, &str, String, u64),
        answer: &Answered,
        project: Option<ProjectIdentity>,
        change: WorkChange,
    ) -> Result<WorkWrite, Error> {
        let answer = serde_json::to_string(answer)
            .map_err(|_unsaid| internal("the answer cannot be kept"))?;
        let receipt = Receipt {
            device: grant.device.clone(),
            operation: operation.to_owned(),
            body,
            answer,
            kept_until: now.saturating_add(RECEIPT_KEEP_MS),
        };
        let forget = self.forgotten(&grant.device, now);
        Ok(WorkWrite {
            project,
            change,
            receipt,
            forget,
        })
    }

    fn forgotten(&self, device: &DeviceId, now: u64) -> Vec<(DeviceId, String)> {
        let mut own: Vec<(&(DeviceId, String), &Receipt)> = (self.book.receipts.iter())
            .filter(|((of, _), _)| of == device)
            .collect();
        own.sort_by_key(|(_, receipt)| receipt.kept_until);
        let over = own
            .len()
            .saturating_add(1)
            .saturating_sub(RECEIPTS_PER_DEVICE_MAX);
        (own.iter().enumerate())
            .filter(|(at, (_, receipt))| *at < over || receipt.kept_until <= now)
            .map(|(_, (key, _))| (*key).clone())
            .collect()
    }
}

/// A change's params as the receipt compares them: their JSON without `_meta`.
pub(super) fn body_of(asked: &impl serde::Serialize) -> String {
    let mut value = serde_json::to_value(asked).unwrap_or(Value::Null);
    if let Some(object) = value.as_object_mut() {
        object.remove("_meta");
    }
    value.to_string()
}

/// A new id `<kind>-<16 hex>` from the run's random numbers, none of `taken`.
pub(super) fn fresh(world: &mut World, kind: &str, taken: impl Fn(&str) -> bool) -> String {
    loop {
        let id = format!("{kind}-{:016x}", world.random());
        if !taken(&id) {
            return id;
        }
    }
}
