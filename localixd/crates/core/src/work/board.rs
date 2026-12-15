//! The board's rules on a change of a task: who may act on it, where it goes in its column, the
//! project's limit in `doing`, and the step it leaves. The actor is what the client says (a
//! person, the agent, a worker); what the device may do is still its grant's (S1).
//!
//! A worker acts only on its own task or one nobody holds, and names only itself as the worker;
//! the agent acts on any. Only a person moves a task into `done`. The agent or a worker moving a
//! task into `doing` takes it (it holds it after, unless the change names the worker). For the
//! agent or a worker, a task that comes to count for its holder (in `doing`, not blocked, not
//! archived) by any change is refused past the project's limit; a person may go past it. A task
//! leaving `doing` is unblocked unless the change says otherwise. Each move, comment, result and
//! reason is a step of its own, in that order.

use localixd_contracts::acp::Error;
use localixd_contracts::ext::work::{
    STEPS_KEPT, WorkActor, WorkColumn, WorkNote, WorkUpdateParams, WorkWords,
};
use localixd_contracts::ids::{DeviceId, WorkId};
use localixd_contracts::store::{TaskStep, WorkRecord};

use super::Work;
use super::change::invalid;
use super::order::{between, renumbered};

/// What a change asks of the board, read from a create or an update.
pub(super) struct Asked<'a> {
    pub(super) actor: &'a WorkActor,
    pub(super) device: &'a DeviceId,
    pub(super) now: u64,
    /// The column to go to; none to stay.
    pub(super) column: Option<WorkColumn>,
    /// The task to stand before; none for the end (or no move).
    pub(super) before: Option<&'a WorkId>,
    /// What its steps say, each a step of its own: a comment, a result and a reason given.
    pub(super) said: Vec<String>,
    /// Whether the change sets `blocked` itself.
    pub(super) blocks: bool,
    /// Whether the change names the task's worker itself.
    pub(super) names_worker: bool,
}

/// `actor` may act on `task`: a worker only on its own or one nobody holds.
pub(super) fn acts_on(actor: &WorkActor, task: &WorkRecord) -> Result<(), Error> {
    match (actor.worker(), &task.worker) {
        (Some(name), Some(holder)) if name != holder => Err(invalid(&format!(
            "the task is {holder}'s: a worker changes only its own task or one nobody holds"
        ))),
        _ => Ok(()),
    }
}

impl Work {
    /// An update's board fields on `after` (the task was `task`): who acts, the worker, the
    /// note, the block, the result, then its column, place and step.
    pub(super) fn updated_board(
        &self,
        task: &WorkRecord,
        after: &mut WorkRecord,
        asked: &WorkUpdateParams,
        device: &DeviceId,
        now: u64,
    ) -> Result<Vec<WorkRecord>, Error> {
        let actor = asked.actor.clone().unwrap_or(WorkActor::Person);
        acts_on(&actor, task)?;
        if let Some(choice) = &asked.worker {
            let named = choice.worker();
            if let (Some(me), Some(other)) = (actor.worker(), &named)
                && me != other
            {
                return Err(invalid("a worker names only itself as the task's worker"));
            }
            after.worker = named;
        }
        for (given, field) in [
            (asked.note.as_ref().map(WorkNote::as_str), &mut after.note),
            (
                asked.blocked.as_ref().map(WorkWords::as_str),
                &mut after.blocked,
            ),
            (
                asked.result.as_ref().map(WorkWords::as_str),
                &mut after.result,
            ),
        ] {
            if let Some(given) = given {
                given.clone_into(field);
            }
        }
        let given = |words: Option<&WorkWords>| {
            words
                .map(|words| words.as_str().to_owned())
                .filter(|words| !words.is_empty())
        };
        let said = [
            asked
                .comment
                .as_ref()
                .map(|comment| comment.as_str().to_owned()),
            given(asked.result.as_ref()),
            given(asked.blocked.as_ref()),
        ]
        .into_iter()
        .flatten()
        .collect();
        let board = Asked {
            actor: &actor,
            device,
            now,
            column: asked.column,
            before: asked.before.as_ref(),
            said,
            blocks: asked.blocked.is_some(),
            names_worker: asked.worker.is_some(),
        };
        self.boarded(Some(task), after, &board)
    }

    /// The board's part of a change to `after` (`before` it was `was`, none for a new task):
    /// its column and place, the limit, the steps. Answers the other tasks given a new place.
    pub(super) fn boarded(
        &self,
        was: Option<&WorkRecord>,
        after: &mut WorkRecord,
        asked: &Asked<'_>,
    ) -> Result<Vec<WorkRecord>, Error> {
        let from = was.map(|was| was.column);
        let to = asked.column.unwrap_or(after.column);
        let moved = from != Some(to);
        let person = matches!(asked.actor, WorkActor::Person);
        if moved && to == WorkColumn::Done && !person {
            return Err(invalid("only a person moves a task into done"));
        }
        if moved && to == WorkColumn::Doing && !person && !asked.names_worker {
            // The agent or a worker taking a task into doing holds it.
            after.worker = asked.actor.worker().cloned();
        }
        after.column = to;
        if from == Some(WorkColumn::Doing) && to != WorkColumn::Doing && !asked.blocks {
            after.blocked.clear();
        }
        if !person {
            self.within_limit(was, after)?;
        }
        let renumbered = if moved || asked.column.is_some() || asked.before.is_some() {
            self.place(after, asked.before, asked.now)?
        } else {
            Vec::new()
        };
        let step = |to: Option<WorkColumn>, text: Option<String>| TaskStep {
            at: asked.now,
            by: asked.actor.clone(),
            device: asked.device.clone(),
            to,
            text,
        };
        if moved {
            after.steps.push(step(Some(to), None));
        }
        for text in &asked.said {
            after.steps.push(step(None, Some(text.clone())));
        }
        let over = after.steps.len().saturating_sub(STEPS_KEPT);
        after.steps.drain(..over);
        Ok(renumbered)
    }

    /// The limit, one rule for the agent and a worker on every path: a task that after the
    /// change counts for its holder (in `doing`, not blocked, not archived) and did not count for
    /// that holder before comes in under the project's limit, or the change is refused.
    fn within_limit(&self, was: Option<&WorkRecord>, after: &WorkRecord) -> Result<(), Error> {
        let counts = |task: &WorkRecord| {
            task.column == WorkColumn::Doing && task.blocked.is_empty() && task.archived.is_none()
        };
        let counted = was.is_some_and(|was| counts(was) && was.worker == after.worker);
        if !counts(after) || counted {
            return Ok(());
        }
        let limit = self.book.doing_limit(Some(&after.project)).get();
        let held = (self.book.work.values())
            .filter(|other| other.id != after.id && other.project == after.project)
            .filter(|other| counts(other) && other.worker == after.worker)
            .count();
        if u64::try_from(held).unwrap_or(u64::MAX) < limit {
            return Ok(());
        }
        let who = (after.worker.as_ref()).map_or("the agent", |name| name.as_str());
        Err(invalid(&format!(
            "{who} holds {held} task(s) in doing, the project's limit is {limit}: \
             hand one in, block it or release it first"
        )))
    }

    /// `task`'s place in its column, before `before` or at the end; the column numbered again
    /// when there is no room, each other task whose place changed answered at its next revision.
    fn place(
        &self,
        task: &mut WorkRecord,
        before: Option<&WorkId>,
        now: u64,
    ) -> Result<Vec<WorkRecord>, Error> {
        let mut column: Vec<&WorkRecord> = (self.book.work.values())
            .filter(|other| other.project == task.project && other.column == task.column)
            .filter(|other| other.id != task.id)
            .collect();
        column.sort_by(|a, b| a.order.cmp(&b.order).then_with(|| a.id.cmp(&b.id)));
        let at = match before {
            None => column.len(),
            Some(id) if *id == task.id => return Err(invalid("a task cannot stand before itself")),
            Some(id) => (column.iter().position(|other| other.id == *id))
                .ok_or_else(|| invalid("before is no task of the column it goes to"))?,
        };
        let orders: Vec<u64> = column.iter().map(|other| other.order).collect();
        let low = at
            .checked_sub(1)
            .and_then(|prev| orders.get(prev))
            .copied()
            .unwrap_or(0);
        let stays = self
            .book
            .work
            .get(&task.id)
            .is_some_and(|was| was.column == task.column)
            && task.order > low
            && orders.get(at).is_none_or(|high| task.order < *high);
        if stays {
            return Ok(Vec::new());
        }
        if let Some(place) = between(&orders, at) {
            task.order = place;
            return Ok(Vec::new());
        }
        let mut again = Vec::new();
        let mut places = renumbered(column.len() + 1);
        for (nth, other) in column.iter().enumerate() {
            if nth == at {
                task.order = places.next().unwrap_or(task.order);
            }
            let place = places.next().unwrap_or(other.order);
            if place != other.order {
                let mut moved = (*other).clone();
                moved.order = place;
                moved.revision = moved.revision.saturating_add(1);
                moved.updated = now;
                again.push(moved);
            }
        }
        if at == column.len() {
            task.order = places.next().unwrap_or(task.order);
        }
        Ok(again)
    }
}
