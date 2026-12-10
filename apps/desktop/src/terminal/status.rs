//! What a program says of its own state (OSC 7501, the program status protocol): at work, waiting
//! for the person, done, stopped on an error. The daemon reads the reports and keeps the records,
//! dropping what was at work as the program ends or its shell prompts again, and what is done or
//! failed once a client types in the terminal; it tells every record each time any changes. What
//! is kept here is the viewer's alone: the records as last told, and the line each has for the
//! person (`lines.rs`), kept in place until they type in the terminal, however the program flips.
//! The words are a program's and untrusted: plain words for the person, never acted on.

#[path = "status/lines.rs"]
mod lines;

use std::collections::{HashMap, HashSet};

/// The most records a terminal keeps, as the daemon keeps at most this many.
const MOST: usize = 256;

/// What a program is doing, by its report. Ordered by how much it wants the person.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Doing {
    /// Waiting for input, at rest.
    Idle,
    Working,
    /// Finished, and the person has not seen it yet.
    Done,
    /// Stopped on an error.
    Error,
    /// It cannot go on without the person.
    Blocked,
}

/// What a blocked program waits for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Asks {
    /// A yes to do something (a command, a file written).
    Permission,
    Question,
    /// A sign-in.
    Auth,
}

/// One record of a terminal's program: its root (`id` empty) or one of its parts (a background
/// agent, `a1`; a path of them, `a1/b`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Status {
    pub id: String,
    pub state: Doing,
    /// What it waits for, while blocked.
    pub asks: Option<Asks>,
    /// The program's stable name (`claude-code`), its own or its nearest parent's.
    pub app: Option<String>,
    pub title: Option<String>,
    pub msg: Option<String>,
    /// How far, 0 to 100, while at work or blocked; none: not known.
    pub progress: Option<u8>,
    /// The number of the change that made it: the same record told again keeps it.
    pub changed: u64,
    /// The number of its line (`lines.rs`): the same while it waits for the person, another
    /// once they typed in the terminal since.
    pub round: u64,
}

/// A record as the terminal keeps it, with its line.
#[derive(Debug)]
struct Kept {
    status: Status,
    /// The record as its line shows it: its last report that wants the person (waiting,
    /// failed, done) in this round; none: no line.
    shown: Option<Status>,
    /// The person typed in the terminal since its line began.
    attended: bool,
}

/// The records of one terminal's program.
#[derive(Debug, Default)]
pub(super) struct Records {
    kept: Vec<Kept>,
    /// Counts the changes: a reader knows by it when to pass the records on.
    changes: u64,
    /// Counts the lines' rounds and the changes of the lines.
    rounds: u64,
    lined: u64,
    /// The changes of the lines a reader was last told of, and whether it has not read them
    /// since (`lines.rs`, `news`).
    told_lined: u64,
    unread: bool,
}

impl Records {
    /// Takes in every record the program reports now: a record not among them is gone, each one
    /// among them replaces its own whole. Whether the records changed.
    pub(super) fn take(&mut self, set: Vec<Status>) -> bool {
        let ids: HashSet<String> = set.iter().map(|status| status.id.clone()).collect();
        let before = self.kept.len();
        let mut unlined = 0;
        self.kept.retain(|kept| {
            let keeps = ids.contains(&kept.status.id);
            unlined += u64::from(!keeps && kept.shown.is_some());
            keeps
        });
        self.lined += unlined;
        let mut changed = self.kept.len() != before;
        for status in set.into_iter().take(MOST) {
            changed |= self.put(status);
        }
        self.changed_if(changed)
    }

    /// `status` in its record's place, or a new record: whether it differs from what was kept.
    fn put(&mut self, status: Status) -> bool {
        let changed = self.changes + 1;
        let at = match (self.kept.iter()).position(|kept| kept.status.id == status.id) {
            Some(at) => {
                let kept = &mut self.kept[at];
                let again = Status {
                    changed: kept.status.changed,
                    ..status.clone()
                };
                if again == kept.status {
                    return false;
                }
                kept.status = Status { changed, ..status };
                at
            }
            None => {
                (self.kept).push(Kept {
                    status: Status { changed, ..status },
                    shown: None,
                    attended: false,
                });
                self.kept.len() - 1
            }
        };
        self.relined(at);
        true
    }

    /// The person has seen the terminal: what is done or failed goes (the daemon lets it go
    /// too, as they type), and a line whose program went on with it. Whether any went.
    pub(super) fn seen(&mut self) -> bool {
        let went = self.keep_only(|state| !matches!(state, Doing::Done | Doing::Error));
        self.attended();
        went
    }

    /// How many times the records changed.
    pub(super) fn changes(&self) -> u64 {
        self.changes
    }

    /// The records, the root first, then by id, each with the app it is of: what the tests read.
    #[cfg(test)]
    pub(super) fn rows(&self) -> Vec<Status> {
        let apps = self.apps();
        let mut rows: Vec<Status> = (self.kept.iter())
            .map(|kept| Self::row(&kept.status, kept, &apps))
            .collect();
        rows.sort_by(|a, b| a.id.cmp(&b.id));
        rows
    }

    /// The record that wants the person most: blocked, then failed, done, at work, at rest; of
    /// two alike, the one changed last.
    pub(super) fn most_urgent(&self) -> Option<Status> {
        let kept =
            (self.kept.iter()).max_by_key(|kept| (kept.status.state, kept.status.changed))?;
        Some(Self::row(&kept.status, kept, &self.apps()))
    }

    /// `status` of record `kept` as it is read: with its round, and the app it is of (its own,
    /// else its nearest parent's that names one, else the root's).
    fn row(status: &Status, kept: &Kept, apps: &HashMap<&str, &str>) -> Status {
        let mut at = status.id.as_str();
        let app = loop {
            if let Some(app) = apps.get(at) {
                break Some((*app).to_string());
            }
            if at.is_empty() {
                break None;
            }
            at = at.rsplit_once('/').map_or("", |(parent, _)| parent);
        };
        Status {
            app,
            round: kept.round(),
            ..status.clone()
        }
    }

    /// The app each record names of itself, by its id: read once for all the records, so
    /// finding each one's is a walk up its parents, not a search of every record.
    fn apps(&self) -> HashMap<&str, &str> {
        (self.kept.iter())
            .filter_map(|kept| Some((kept.status.id.as_str(), kept.status.app.as_deref()?)))
            .collect()
    }

    fn keep_only(&mut self, kept: impl Fn(Doing) -> bool) -> bool {
        let before = self.kept.len();
        let mut unlined = 0;
        self.kept.retain(|record| {
            let keeps = kept(record.status.state);
            unlined += u64::from(!keeps && record.shown.is_some());
            keeps
        });
        self.lined += unlined;
        self.changed_if(self.kept.len() != before)
    }

    fn changed_if(&mut self, changed: bool) -> bool {
        if changed {
            self.changes += 1;
        }
        changed
    }
}

#[cfg(test)]
#[path = "status_tests.rs"]
mod tests;
