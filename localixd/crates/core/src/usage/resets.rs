//! When a figure goes stale: one due moment per harness, its windows' nearest reset still to
//! come, armed only while a client watches. Never a period (E5).

use std::time::Duration;

use localixd_contracts::ids::HarnessId;
use localixd_contracts::time::Timestamp;

use super::{Due, Usage};
use crate::{ConnId, World, machine};

impl Usage {
    /// Stable monotonic slot for `harness` so removing or reordering harnesses in the pool never
    /// misroutes an armed `Due::Reset`.
    fn slot_of(&mut self, harness: &HarnessId) -> u32 {
        if let Some(&slot) = self.slots.get(harness) {
            return slot;
        }
        let slot = self.next_slot;
        self.next_slot = self.next_slot.saturating_add(1);
        self.slots.insert(harness.clone(), slot);
        self.by_slot.insert(slot, harness.clone());
        slot
    }

    /// A watcher from now on: each harness that said a window gets its nearest reset armed.
    pub(super) fn watch(&mut self, world: &mut World, conn: ConnId) {
        self.watchers.insert(conn);
        let said: Vec<HarnessId> = self
            .entries
            .iter()
            .filter(|(harness, entry)| self.covers(harness) && entry.reset.is_none())
            .map(|(harness, _)| harness.clone())
            .collect();
        for harness in &said {
            self.set_reset(world, harness);
        }
    }

    /// With no watcher left, no reset stays armed.
    pub(super) fn unwatch(&mut self, world: &mut World, conn: ConnId) {
        if !self.watchers.remove(&conn) || !self.watchers.is_empty() {
            return;
        }
        let harnesses: Vec<HarnessId> = self.entries.keys().cloned().collect();
        for harness in &harnesses {
            self.disarm_reset(world, harness);
        }
    }

    pub(super) fn disarm_reset(&mut self, world: &mut World, harness: &HarnessId) {
        let slot = self.slots.get(harness).copied();
        if self.entry_mut(harness).reset.take().is_some()
            && let Some(slot) = slot
        {
            world.disarm(&machine::Due::Usage(Due::Reset(slot)));
        }
    }

    /// Arms the harness's reset for its windows' nearest reset still to come, or none.
    pub(super) fn set_reset(&mut self, world: &mut World, harness: &HarnessId) {
        self.disarm_reset(world, harness);
        if world.pool().entry(harness).is_none() {
            return;
        }
        let wall = world.wall_millis();
        let next = self.entry(harness).and_then(|entry| {
            entry
                .windows
                .iter()
                .filter_map(|window| window.resets_at.as_ref().and_then(Timestamp::unix_millis))
                .filter(|at| *at > wall)
                .min()
        });
        let Some(next) = next else {
            return;
        };
        let slot = self.slot_of(harness);
        let at = world.now().after(Duration::from_millis(next - wall));
        world.arm(at, machine::Due::Usage(Due::Reset(slot)));
        self.entry_mut(harness).reset = Some(at);
    }

    /// A window reset: its figure says nothing now. The watchers are told, and the next reset
    /// is armed.
    pub(super) fn due_reset(&mut self, world: &mut World, slot: u32) {
        let Some(harness) = self.by_slot.get(&slot).cloned() else {
            return;
        };
        self.entry_mut(&harness).reset = None;
        if self.watchers.is_empty() {
            return;
        }
        self.tell(world, &harness);
        self.set_reset(world, &harness);
    }
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use std::collections::BTreeMap;

    use localixd_contracts::ext::harnesses::{HarnessSource, HarnessStateKind, HarnessSummary};
    use localixd_contracts::ext::usage::{UsageWindow, WindowId};
    use localixd_contracts::ids::HarnessId;
    use localixd_contracts::time::{Now, Timestamp};
    use localixd_contracts::wire::Percent;

    use super::*;
    use crate::harnesses::{Checked, HarnessEntry, Pool};
    use crate::usage::{Limits, Named, UsedOf, WindowAt};

    fn entry(name: &str) -> HarnessEntry {
        HarnessEntry {
            summary: HarnessSummary {
                id: HarnessId::try_from(name.to_owned()).unwrap(),
                name: name.to_owned(),
                description: None,
                icon: None,
                state: HarnessStateKind::Ready.into(),
                source: Some(HarnessSource::Config.into()),
            },
            launch: None,
            sessions_dir: None,
            checked: Checked::default(),
        }
    }

    #[test]
    fn stable_reset_slots_survive_removing_an_earlier_harness() {
        let a = HarnessId::try_from("a".to_owned()).unwrap();
        let b = HarnessId::try_from("b".to_owned()).unwrap();
        let pool = Pool::new(vec![entry("a"), entry("b")], None);
        let mut world = World::new("0".to_owned(), pool, 1, 1_000);
        let window_id = WindowId::try_from("w".to_owned()).unwrap();
        let limits = Limits {
            at: Vec::new(),
            window: WindowAt::Each(Vec::new()),
            used: vec!["used".to_owned()],
            used_of: UsedOf::One,
            resets: None,
            windows: BTreeMap::from([(
                "w".to_owned(),
                Named {
                    id: window_id.clone(),
                    label: "W".to_owned(),
                },
            )]),
            ask: None,
        };
        let mut usage = Usage::new(BTreeMap::from([(b.clone(), limits)]));
        usage.entry_mut(&b).windows = vec![UsageWindow {
            id: window_id,
            label: "W".to_owned(),
            used_percent: Percent::try_from(50.0).unwrap(),
            resets_at: Timestamp::from_unix_millis(5_000),
            seen_at: Timestamp::from_unix_millis(1_000),
        }];
        usage.watch(&mut world, ConnId::new(1));
        assert_eq!(world.deadlines.next(), Some(Now::from_millis(4_000)));
        // Replace pool entries with `a` removed so `b`'s index shifts from 1 -> 0.
        world.pool = Pool::new(vec![entry("b")], None);
        world.now = Now::from_millis(4_000);
        let Some(machine::Due::Usage(Due::Reset(slot))) = world.deadlines.take_due(world.now)
        else {
            panic!("expected reset due");
        };
        usage.due_reset(&mut world, slot);
        assert!(usage.entry(&b).is_some_and(|e| e.reset.is_none()));
        assert!(usage.entry(&a).is_none());
    }
}
