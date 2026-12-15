//! The session files of the index's cases: `alpha` given turn marks (a line `{"type":"start"}`
//! begins a turn, `{"type":"done"}` ends it, `{"type":"stop"}` ends it cancelled, each naming its
//! turn at `id` when it does), its files kept as lines, read on from where a read stopped as the
//! shell reads a real one; a file replaced is another inode, read afresh.

use std::collections::BTreeMap;

use localixd_contracts::meta::TurnStop;
use localixd_core::index::{Mark, TurnMarks};
use localixd_core::sessions::{Match, Rules};
use localixd_core::{Input, Lines, LinesAsk, LinesPlace, WatchEvent};

use crate::driver::{ALPHA, Daemon, ROOT, harness};

fn kind(is: &str) -> Vec<Match> {
    vec![Match {
        field: vec!["type".to_owned()],
        is: vec![is.to_owned()],
    }]
}

fn mark(is: &str) -> Mark {
    Mark {
        all: kind(is),
        not: Vec::new(),
        turn: Some(vec!["id".to_owned()]),
    }
}

/// `alpha`'s turn marks.
pub(crate) fn marks() -> TurnMarks {
    TurnMarks {
        began: vec![mark("start")],
        ended: vec![
            (mark("done"), TurnStop::EndTurn),
            (mark("stop"), TurnStop::Cancelled),
        ],
    }
}

impl Daemon {
    /// A daemon whose `alpha` gives turn marks.
    pub(crate) fn marked() -> Self {
        let rules = Rules {
            turns: Some(marks()),
            ..Rules::default()
        };
        Self::with_rules(BTreeMap::from([(harness(ALPHA), rules)]))
    }

    /// `alpha` writes `lines` to its session file `name`; the watch says so.
    pub(crate) fn write(&mut self, name: &str, lines: &[&str]) {
        let file = self
            .files
            .entry(format!("{ROOT}/{name}"))
            .or_insert((1, Vec::new()));
        file.1.extend(lines.iter().map(|line| (*line).to_owned()));
        self.say(&[name.to_owned()]);
    }

    /// `alpha`'s session file `name` replaced by one holding `lines`, unheard yet.
    pub(crate) fn replace(&mut self, name: &str, lines: &[&str]) {
        let file = self
            .files
            .entry(format!("{ROOT}/{name}"))
            .or_insert((1, Vec::new()));
        *file = (
            file.0 + 1,
            lines.iter().map(|line| (*line).to_owned()).collect(),
        );
    }

    /// A read of a file's new lines, as the shell answers it.
    pub(crate) fn lines(&self, asked: &LinesAsk) -> Option<Lines> {
        let (ino, lines) = self.files.get(&asked.path)?;
        let count = u64::try_from(lines.len()).unwrap();
        let kept = asked
            .from
            .filter(|from| from.ino == *ino && from.next <= count);
        let start = kept.map_or(0, |from| usize::try_from(from.next).unwrap());
        Some(Lines {
            place: LinesPlace {
                dev: 1,
                ino: *ino,
                next: count,
            },
            lines: lines[start..].to_vec(),
            more: false,
            fresh: kept.is_none(),
        })
    }

    /// The watch of `alpha`'s folder says these names changed.
    pub(crate) fn say(&mut self, names: &[String]) {
        let names = Some(names.to_vec());
        let harness = harness(ALPHA);
        self.feed(Input::Watch(WatchEvent::Names { harness, names }));
    }

    /// The clock moves on, and what came due is due.
    pub(crate) fn tick(&mut self, millis: u64) {
        self.now += millis;
        if self
            .core
            .next_due()
            .is_some_and(|due| due.as_millis() <= self.now)
        {
            self.feed(Input::Due);
        }
    }
}
