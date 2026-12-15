//! A task on the person's board: the column it is in, its place there, its note, the worker that
//! holds it, why it is blocked, what was handed in, and the steps that brought it there, each by
//! a person, the main agent or a named worker ([`WorkActor`]). The daemon keeps one board for every
//! client, so no client keeps a second model of it.
//!
//! Who acts is a label of the process, said by the client; the security boundary stays the
//! device's grant (S1). The rules it carries are the board's own: a worker changes only its own
//! task or one nobody holds, only a person moves a task into `done`, and a worker or the agent
//! takes no more than the project's limit into `doing` (a person may go past it).

use serde::{Deserialize, Serialize};

use crate::ids::DeviceId;
use crate::time::Timestamp;
use crate::wire::{Count, Open, OpenKind, Tagged, Variant, Whole, chars_within, present, text};

/// The most characters of a task's note.
pub const WORK_NOTE_MAX: usize = 20_000;

/// The most characters of a reason, a result or a comment.
pub const WORK_WORDS_MAX: usize = 2_000;

/// The most steps a task keeps: past it, its oldest goes.
pub const STEPS_KEPT: usize = 50;

/// The most bytes of a worker's name.
pub const WORKER_NAME_MAX: usize = 40;

/// A project's limit of tasks one worker (or the agent) holds in `doing`.
pub type DoingLimit = Whole<1, 9>;

/// The limit a project has until a person sets one.
pub const DOING_LIMIT_DEFAULT: u64 = 1;

/// A task's place in its column: clients show the column's tasks by it, the lowest first.
pub type WorkOrder = Count;

/// A column of the board.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WorkColumn {
    /// Ideas, not to be done until a person moves one on. Where a new task goes.
    Backlog,
    /// To be done.
    Todo,
    /// Being done.
    Doing,
    /// Handed in, waiting for a person.
    Review,
    /// Accepted by a person.
    Done,
    /// Given up, kept to be seen.
    Discarded,
}

impl Variant for WorkColumn {}

impl WorkColumn {
    /// Every column, left to right.
    pub const ALL: [Self; 6] = [
        Self::Backlog,
        Self::Todo,
        Self::Doing,
        Self::Review,
        Self::Done,
        Self::Discarded,
    ];

    /// Its name on the wire and in the store.
    #[must_use]
    pub const fn name(self) -> &'static str {
        match self {
            Self::Backlog => "backlog",
            Self::Todo => "todo",
            Self::Doing => "doing",
            Self::Review => "review",
            Self::Done => "done",
            Self::Discarded => "discarded",
        }
    }

    /// The column of a name; none for a name no column has.
    #[must_use]
    pub fn parse(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|column| column.name() == name)
    }
}

/// 1 to 40 of `A-Z`, `a-z`, `0-9`, `-`, `_`, `.` and `:`; never `person` or `agent`, the names of
/// the other two actors.
fn worker(text: &str) -> Option<&str> {
    let fits = (1..=WORKER_NAME_MAX).contains(&text.len())
        && text
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"-_.:".contains(&byte));
    (fits && text != "person" && text != "agent").then_some(text)
}

text!(
    /// A worker's short name (`tests`, `ui-2`): 1 to 40 of `A-Z`, `a-z`, `0-9`, `-`, `_`, `.`
    /// and `:`, never `person` or `agent`.
    WorkerName,
    "a worker's name (1 to 40 of A-Z, a-z, 0-9, - _ . :, not person or agent)",
    worker
);

text!(
    /// A worker to hold a task, or `""` to release it.
    WorkerChoice,
    "a worker's name, or \"\" to release the task",
    |text| if text.is_empty() {
        Some(text)
    } else {
        worker(text)
    }
);

impl WorkerChoice {
    /// The worker named; none when it releases the task.
    #[must_use]
    pub fn worker(&self) -> Option<WorkerName> {
        WorkerName::try_from(self.as_str().to_owned()).ok()
    }
}

text!(
    /// A task's note: 0 to 20 000 characters, any lines; `""` clears it.
    WorkNote,
    "a note (0 to 20000 characters)",
    |text| chars_within(text, 0, WORK_NOTE_MAX).then_some(text)
);

text!(
    /// Why a task is blocked, or what was handed in: 0 to 2000 characters, any lines; `""`
    /// clears it.
    WorkWords,
    "words (0 to 2000 characters)",
    |text| chars_within(text, 0, WORK_WORDS_MAX).then_some(text)
);

text!(
    /// A comment on a task: 1 to 2000 characters, any lines.
    WorkComment,
    "a comment (1 to 2000 characters)",
    |text| chars_within(text, 1, WORK_WORDS_MAX).then_some(text)
);

/// Who makes a change: a person, the main agent, or a worker by its name.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum WorkActor {
    /// A person, at any client.
    Person,
    /// The main agent: acts on any task, but never into `done` or past the limit.
    Agent,
    /// A worker: acts only on its own task or one nobody holds.
    Worker {
        /// Its name.
        name: WorkerName,
    },
}

impl Tagged for WorkActor {
    const TAG: &'static str = "kind";
    const KINDS: &'static [&'static str] = &["person", "agent", "worker"];
}

impl WorkActor {
    /// The worker a task held by this actor names: its own name for a worker, none otherwise.
    #[must_use]
    pub const fn worker(&self) -> Option<&WorkerName> {
        match self {
            Self::Worker { name } => Some(name),
            Self::Person | Self::Agent => None,
        }
    }
}

/// One step of a task: it was made, moved, handed in, blocked or commented on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct WorkStepEntry {
    /// When.
    pub at: Timestamp,
    /// Who; a kind a newer daemon added is read and kept.
    pub by: OpenKind<WorkActor>,
    /// The device it came from.
    pub device: DeviceId,
    /// The column it moved to; absent when it stayed.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<Open<WorkColumn>>,
    /// What was said: a comment, what was handed in, or why it is blocked; absent for none.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<WorkWords>,
}

/// `steps` when present: 1 to [`STEPS_KEPT`].
pub(super) fn some_steps<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Vec<WorkStepEntry>>, D::Error> {
    let steps = Vec::<WorkStepEntry>::deserialize(deserializer)?;
    if (1..=STEPS_KEPT).contains(&steps.len()) {
        Ok(Some(steps))
    } else {
        Err(serde::de::Error::custom("1 to 50 steps"))
    }
}

crate::wire::objects!(WorkStepEntry);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_worker_name_is_a_short_word_never_person_or_agent() {
        for good in ["tests", "ui-2", "a.b:c_d", &"w".repeat(40)] {
            assert!(WorkerName::try_from(good.to_owned()).is_ok(), "{good}");
        }
        for bad in ["", "person", "agent", "a b", "é", &"w".repeat(41)] {
            assert!(WorkerName::try_from(bad.to_owned()).is_err(), "{bad}");
        }
        assert!(
            WorkerChoice::try_from(String::new())
                .unwrap()
                .worker()
                .is_none()
        );
    }

    #[test]
    fn an_actor_is_tagged_by_its_kind() {
        let worker: WorkActor =
            serde_json::from_str(r#"{"kind":"worker","name":"tests"}"#).unwrap();
        assert_eq!(worker.worker().map(WorkerName::as_str), Some("tests"));
        let person: WorkActor = serde_json::from_str(r#"{"kind":"person"}"#).unwrap();
        assert_eq!(person, WorkActor::Person);
        assert!(serde_json::from_str::<WorkActor>(r#"{"kind":"worker"}"#).is_err());
    }

    #[test]
    fn every_column_reads_back_by_its_name() {
        for column in WorkColumn::ALL {
            assert_eq!(WorkColumn::parse(column.name()), Some(column));
        }
        assert_eq!(WorkColumn::parse("Doing"), None);
    }
}
