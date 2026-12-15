//! The work of a recording read back (`recorded_format.rs`, `migrations.rs`): each project
//! identity, task and receipt as the recording's JSON says it, the damaged rows as nothing. A
//! recording made before the board (step 11) holds no task's place: the place a migrated task was
//! given is checked by `migrations.rs` (`the_board_step_puts_every_task_in_backlog_in_the_order_made`),
//! and here only where the recording says it.

use localixd_contracts::store::{Store, TaskStep, WorkRecord};
use localixd_store::SqliteStore;
use serde_json::{Value, json};

/// A step as the recording writes it.
fn step(step: &TaskStep) -> Value {
    let mut row = json!({ "at": step.at, "by": step.by, "device": step.device.as_str() });
    if let Some(to) = step.to {
        row["to"] = json!(to.name());
    }
    if let Some(text) = &step.text {
        row["text"] = json!(text);
    }
    row
}

/// A task as the recording writes it: what it does not hold is left out.
fn task(w: &WorkRecord) -> Value {
    let mut row = json!({ "id": w.id.as_str(), "project": w.project.as_str(),
        "title": w.title, "revision": w.revision, "made": w.made, "updated": w.updated,
        "order": w.order });
    if let Some(at) = w.archived {
        row["archived"] = json!(at);
    }
    if let Some(chat) = &w.chat {
        row["chat"] = json!({ "session": chat.session.as_str(), "harness": chat.harness.as_str() });
    }
    if !w.resources.is_empty() {
        row["resources"] = json!(w.resources);
    }
    if w.column != localixd_contracts::ext::work::WorkColumn::Backlog {
        row["column"] = json!(w.column.name());
    }
    for (key, text) in [
        ("note", &w.note),
        ("blocked", &w.blocked),
        ("result", &w.result),
    ] {
        if !text.is_empty() {
            row[key] = json!(text);
        }
    }
    if let Some(worker) = &w.worker {
        row["worker"] = json!(worker.as_str());
    }
    if !w.steps.is_empty() {
        row["steps"] = w.steps.iter().map(step).collect();
    }
    row
}

/// The work by id (project identities, tasks, receipts); a recording of a format before the
/// work tables has none.
pub(crate) fn work_read_as_recorded(store: &SqliteStore, expected: &Value) {
    let kept = Store::work(store).unwrap();
    let projects: Vec<Value> = (kept.projects.iter())
        .map(|p| {
            let mut row = json!({ "id": p.id.as_str(), "root": p.root, "made": p.made });
            if p.doing_limit.get() != 1 {
                row["doingLimit"] = json!(p.doing_limit.get());
            }
            row
        })
        .collect();
    let recorded_work = expected.get("work").cloned().unwrap_or_else(|| json!([]));
    let work: Vec<Value> = (kept.work.iter())
        .map(|w| {
            let mut row = task(w);
            // A recording before the board holds no place: the migration's is checked apart.
            let placed = (recorded_work.as_array().into_iter().flatten())
                .any(|t| t["id"] == row["id"] && t.get("order").is_some());
            if !placed {
                row.as_object_mut().map(|row| row.remove("order"));
            }
            row
        })
        .collect();
    let receipts: Vec<Value> = (kept.receipts.iter())
        .map(|r| {
            json!({ "device": r.device.as_str(), "operation": r.operation, "body": r.body,
                "answer": r.answer, "keptUntil": r.kept_until })
        })
        .collect();
    for (key, read) in [
        ("projectIds", projects),
        ("work", work),
        ("receipts", receipts),
    ] {
        let recorded = expected.get(key).cloned().unwrap_or_else(|| json!([]));
        assert_eq!(
            Value::from(read),
            recorded,
            "{key}: the rows damaged by hand read as nothing"
        );
    }
}
