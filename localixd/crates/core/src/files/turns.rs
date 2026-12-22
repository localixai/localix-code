//! The turns of the changes that put something in a folder: one at a time in a root, and in a
//! root and one inside it, in the order they came, so what the shell checked of the folders above
//! an entry (`Place::made`) is so still when the entry is put there. A change waits here, never in
//! the shell, so it goes with its device's access whatever it waits for ([`Files::regranted`]);
//! a root is let go only once its change has really ended, however late.
//!
//! A change takes its place as it comes ([`Turns::arrive`]), before its root's real path is known:
//! the reads of the roots end in any order. Until it is known, those its connection sent after it
//! wait, as their roots may be the same; another connection's wait only for roots known.
//!
//! [`Files::regranted`]: super::Files::regranted

use std::collections::{BTreeMap, BTreeSet};
use std::ops::Bound;
use std::path::{Path, PathBuf};

use localixd_contracts::frame::ReqId;

use crate::ConnId;
use crate::machine::Caller;

/// A change's place: its number, higher than that of any that came before it, and its root.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Turn {
    pub(super) number: u64,
    pub(super) root: String,
}

/// A root with a change running or waiting.
#[derive(Debug, Default)]
struct Root {
    running: bool,
    /// The numbers of those that wait.
    waiting: BTreeSet<u64>,
}

/// A change that waits, its root known.
#[derive(Debug)]
struct Waits<W> {
    root: String,
    conn: ConnId,
    waiter: W,
}

/// Which roots a change runs in, real paths no two of which overlap, and the changes that wait.
#[derive(Debug)]
pub(super) struct Turns<W> {
    last: u64,
    /// The numbers of the changes whose root is not known yet.
    unread: BTreeMap<Caller, u64>,
    waiting: BTreeMap<u64, Waits<W>>,
    /// Ordered by component, so the roots inside one follow it.
    roots: BTreeMap<PathBuf, Root>,
}

impl<W> Default for Turns<W> {
    fn default() -> Self {
        Self {
            last: 0,
            unread: BTreeMap::new(),
            waiting: BTreeMap::new(),
            roots: BTreeMap::new(),
        }
    }
}

impl<W> Turns<W> {
    /// The change `from` came, its root not known yet: it takes its place after those before it,
    /// or keeps the one it has.
    pub(super) fn arrive(&mut self, from: Caller) {
        self.last = self.last.saturating_add(1);
        self.unread.entry(from).or_insert(self.last);
    }

    /// The change `from`, whose root is not known, gives back the place it took; whether it had
    /// one. Those of its connection may go then ([`Turns::next_of`]).
    pub(super) fn leave(&mut self, from: Caller) -> bool {
        self.unread.remove(&from).is_some()
    }

    /// Every change of `conn` whose root is not known gives its place back, as [`Turns::leave`].
    pub(super) fn left(&mut self, conn: ConnId) {
        self.unread.retain(|from, _| from.conn != conn);
    }

    /// The change `from` is for `root` and `waiter` waits for it, in the place taken as it came:
    /// its number. It goes with [`Turns::next_of`], at once when nothing is before it, and those
    /// it held may too.
    pub(super) fn ask(&mut self, from: Caller, root: &str, waiter: W) -> u64 {
        self.arrive(from);
        let number = self.unread.remove(&from).unwrap_or(self.last);
        let waits = Waits {
            root: root.to_owned(),
            conn: from.conn,
            waiter,
        };
        self.waiting.insert(number, waits);
        let on = self.roots.entry(PathBuf::from(root)).or_default();
        on.waiting.insert(number);
        number
    }

    /// The changes that wait with their root known, in the order they came: each one's number,
    /// root and waiter.
    pub(super) fn waiting(&self) -> impl Iterator<Item = (u64, &str, &W)> {
        (self.waiting.iter()).map(|(number, on)| (*number, on.root.as_str(), &on.waiter))
    }

    /// Takes the change `number` out of those that wait, with its root; none when it runs or is
    /// over. Those behind it may go then ([`Turns::next`]).
    pub(super) fn forget(&mut self, number: u64) -> Option<(String, W)> {
        let Waits { root, waiter, .. } = self.waiting.remove(&number)?;
        self.changed(&root, |on| {
            on.waiting.remove(&number);
        });
        Some((root, waiter))
    }

    /// The change that ran in `root` has ended. Those behind it may go then ([`Turns::next`]).
    pub(super) fn ended(&mut self, root: &str) {
        self.changed(root, |on| on.running = false);
    }

    /// The changes that may go now that a place of `conn` was given back or its root is known, as
    /// [`Turns::next`].
    pub(super) fn next_of(&mut self, conn: ConnId) -> Vec<(Turn, W)> {
        let roots: BTreeSet<String> = (self.waiting.values())
            .filter(|on| on.conn == conn)
            .map(|on| on.root.clone())
            .collect();
        let mut going: Vec<(Turn, W)> = roots.iter().flat_map(|root| self.next(root)).collect();
        going.sort_unstable_by_key(|(turn, _)| turn.number);
        going
    }

    /// The changes that may go now in `root`, in a folder inside it or in one above it, taken in
    /// the order they came; each holds its root until [`Turns::ended`].
    pub(super) fn next(&mut self, root: &str) -> Vec<(Turn, W)> {
        let mut first: Vec<(u64, PathBuf)> = self
            .overlapping(Path::new(root))
            .filter_map(|(path, on)| Some((*on.waiting.first()?, path.clone())))
            .collect();
        first.sort_unstable();
        let mut going = Vec::new();
        for (number, path) in first {
            let before = self
                .overlapping(&path)
                .any(|(_, on)| on.running || on.waiting.first().is_some_and(|on| *on < number));
            if before || self.unread_before(number) {
                continue;
            }
            if let (Some(on), Some(Waits { root, waiter, .. })) =
                (self.roots.get_mut(&path), self.waiting.remove(&number))
            {
                on.waiting.remove(&number);
                on.running = true;
                going.push((Turn { number, root }, waiter));
            }
        }
        going
    }

    /// Whether the connection of the change `number` sent one before it whose root is not known.
    fn unread_before(&self, number: u64) -> bool {
        self.waiting.get(&number).is_some_and(|on| {
            let of = |req| Caller { conn: on.conn, req };
            (self.unread)
                .range(of(ReqId::new(0))..=of(ReqId::new(u64::MAX)))
                .any(|(_, unread)| *unread < number)
        })
    }

    /// The roots with a change that are `root`, a folder above it or one inside it.
    fn overlapping<'a>(&'a self, root: &'a Path) -> impl Iterator<Item = (&'a PathBuf, &'a Root)> {
        let above = (root.ancestors()).filter_map(|folder| self.roots.get_key_value(folder));
        let inside = (self.roots)
            .range::<Path, _>((Bound::Excluded(root), Bound::Unbounded))
            .take_while(move |(path, _)| path.starts_with(root));
        above.chain(inside)
    }

    /// `root` changed by `change`, and forgotten once nothing runs or waits there.
    fn changed(&mut self, root: &str, change: impl FnOnce(&mut Root)) {
        if let Some(on) = self.roots.get_mut(Path::new(root)) {
            change(on);
            if !on.running && on.waiting.is_empty() {
                self.roots.remove(Path::new(root));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use localixd_contracts::frame::ReqId;
    use proptest::prelude::*;

    use super::Turns;
    use crate::ConnId;
    use crate::machine::Caller;

    const NONE: [u8; 0] = [];

    /// The call `req` of the one connection here.
    fn call(req: u64) -> Caller {
        Caller {
            conn: ConnId::new(1),
            req: ReqId::new(req),
        }
    }

    fn went(turns: &mut Turns<u8>, root: &str) -> Vec<u8> {
        (turns.next(root).into_iter())
            .map(|(_, waiter)| waiter)
            .collect()
    }

    fn asked(turns: &mut Turns<u8>, root: &str, waiter: u8) -> Vec<u8> {
        turns.ask(call(waiter.into()), root, waiter);
        went(turns, root)
    }

    fn ended(turns: &mut Turns<u8>, root: &str) -> Vec<u8> {
        turns.ended(root);
        went(turns, root)
    }

    #[test]
    fn changes_go_one_at_a_time_where_their_roots_overlap_in_the_order_asked() {
        let mut turns = Turns::default();
        assert_eq!(asked(&mut turns, "/work/a", 1), [1]);
        assert_eq!(asked(&mut turns, "/work/ab", 2), [2]);
        // The folder above both waits for both, and one asked for after it waits for it.
        assert_eq!(asked(&mut turns, "/work", 3), NONE);
        assert_eq!(asked(&mut turns, "/work/c", 4), NONE);
        assert_eq!(asked(&mut turns, "/else", 5), [5]);
        assert_eq!(ended(&mut turns, "/work/a"), NONE);
        assert_eq!(ended(&mut turns, "/work/ab"), [3]);
        assert_eq!(asked(&mut turns, "/work/c/d", 6), NONE);
        assert_eq!(asked(&mut turns, "/work/e", 7), NONE);
        assert_eq!(ended(&mut turns, "/work"), [4, 7]);
        assert_eq!(ended(&mut turns, "/work/c"), [6]);
        assert_eq!(ended(&mut turns, "/work/c/d"), NONE);
        assert_eq!(asked(&mut turns, "/work/c", 8), [8]);
    }

    #[test]
    fn one_that_waits_no_more_lets_those_behind_it_go() {
        let mut turns = Turns::default();
        assert_eq!(asked(&mut turns, "/work/a", 1), [1]);
        let above = turns.ask(call(2), "/work", 2);
        assert_eq!(asked(&mut turns, "/work/b", 3), NONE);
        assert_eq!(turns.forget(above), Some(("/work".to_owned(), 2)));
        assert_eq!(went(&mut turns, "/work"), [3]);
        assert_eq!(turns.forget(above), None);
    }

    /// Whether one of two roots is the other, or is in it.
    fn overlap(one: &str, other: &str) -> bool {
        let inside = |a: &str, b: &str| a == b || a.starts_with(&format!("{b}/"));
        inside(one, other) || inside(other, one)
    }

    proptest! {
        #![proptest_config(ProptestConfig {
            rng_seed: proptest::test_runner::RngSeed::Fixed(0x5eed_70e5),
            ..ProptestConfig::default()
        })]

        /// Against a plain list of what was asked: what goes is each one that overlaps nothing
        /// before it that has not ended, no sooner and no later, and nothing is kept at the end.
        #[test]
        fn what_goes_is_what_nothing_before_it_overlaps(
            steps in proptest::collection::vec((0..4_u8, 0..6_usize, 0..60_usize), 1..60)
        ) {
            const ROOTS: [&str; 6] = ["/r", "/r/a", "/r/a/x", "/r/ab", "/r/b", "/s"];
            let mut turns = Turns::default();
            // Each change not over, in the order asked: its number, its root, whether it runs.
            let mut model: Vec<(u64, &str, bool)> = Vec::new();
            let mut asked = 0;
            let mut steps = steps.into_iter();
            loop {
                let (kind, root, pick) = match steps.next() {
                    Some(step) => step,
                    None if model.is_empty() => break,
                    None => (2, 0, 0),
                };
                let chosen: Vec<usize> = (0..model.len())
                    .filter(|at| model[*at].2 == (kind != 3))
                    .collect();
                let root = if kind < 2 {
                    asked += 1;
                    model.push((turns.ask(call(asked), ROOTS[root], 0), ROOTS[root], false));
                    ROOTS[root]
                } else if chosen.is_empty() {
                    continue;
                } else {
                    let (number, root, runs) = model.remove(chosen[pick % chosen.len()]);
                    prop_assert_eq!(turns.forget(number).is_some(), !runs);
                    if runs {
                        turns.ended(root);
                    }
                    root
                };
                let mut due = Vec::new();
                for at in 0..model.len() {
                    let (number, root, runs) = model[at];
                    if !runs && !model[..at].iter().any(|(_, on, _)| overlap(on, root)) {
                        model[at].2 = true;
                        due.push(number);
                    }
                }
                let next = turns.next(root);
                let went: Vec<u64> = next.iter().map(|(turn, _)| turn.number).collect();
                prop_assert_eq!(went, due);
            }
            prop_assert!(turns.roots.is_empty() && turns.waiting.is_empty());
        }
    }
}
