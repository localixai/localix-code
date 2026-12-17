//! Reusable scratch collections for matching rows that scrolled to a new `y` in O(rows)
//! without per-frame heap allocations (mem-reuse-collections).

use std::collections::HashMap;

use localixd_vt::{Row, RowId};

use super::KeptRow;

/// Reusable scratch buffers for matching moved rows across frames.
#[derive(Debug, Default)]
pub(super) struct MoveScratch {
    by_engine: HashMap<RowId, usize>,
    overwritten: Vec<bool>,
    pub(super) taken: HashMap<RowId, KeptRow>,
}

impl MoveScratch {
    /// Extracts rows from `rows` whose engine id appears at another `y` in `incoming` in O(rows),
    /// moving out of overwritten slots with zero clones, reusing existing allocations.
    pub(super) fn take_moved(&mut self, rows: &mut [KeptRow], incoming: &[Row]) {
        self.taken.clear();
        let any_moved = incoming.iter().any(|row| {
            rows.get(usize::from(row.y))
                .is_none_or(|kept| kept.engine != row.id)
        });
        if !any_moved {
            return;
        }
        self.by_engine.clear();
        for (idx, kept) in rows.iter().enumerate() {
            if kept.id != 0 {
                self.by_engine.insert(kept.engine, idx);
            }
        }
        self.overwritten.clear();
        self.overwritten.resize(rows.len(), false);
        for row in incoming {
            let y = usize::from(row.y);
            if rows.get(y).is_some_and(|kept| kept.engine != row.id) {
                self.overwritten[y] = true;
            }
        }
        for row in incoming {
            let y = usize::from(row.y);
            if rows.get(y).is_some_and(|kept| kept.engine == row.id)
                || self.taken.contains_key(&row.id)
            {
                continue;
            }
            if let Some(&old_idx) = self.by_engine.get(&row.id) {
                let kept = if self.overwritten[old_idx] {
                    std::mem::take(&mut rows[old_idx])
                } else {
                    rows[old_idx].clone()
                };
                self.taken.insert(row.id, kept);
            }
        }
    }
}
