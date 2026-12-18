//! Bounded LRU cache of live remote machine connections for `mcp_stdio/pool.rs` (S6).

use std::collections::{BTreeMap, VecDeque};

use super::Target;

/// Maximum cached remote machine connections (matches relay `machines_per_account`).
const MAX_REMOTES: usize = 16;

#[derive(Default)]
pub(super) struct RemoteCache {
    by_id: BTreeMap<String, Target>,
    order: VecDeque<String>,
}

impl RemoteCache {
    pub(super) fn get(&self, id: &str) -> Option<&Target> {
        self.by_id.get(id)
    }

    pub(super) fn remove(&mut self, id: &str) {
        let _removed = self.by_id.remove(id);
        self.order.retain(|seen| seen != id);
    }

    pub(super) fn touch(&mut self, id: &str) {
        self.order.retain(|seen| seen != id);
        self.order.push_back(id.to_owned());
    }

    /// Finds a live cached remote matching `wanted` by exact device id or unique name/hostname/
    /// >=8-character id prefix so repeated calls skip the relay `machines/list` round-trip.
    pub(super) fn find_alive(&mut self, wanted: &str) -> Option<Target> {
        if let Some(cached) = self.by_id.get(wanted)
            && cached.client.is_alive()
        {
            let target = cached.clone();
            self.touch(wanted);
            return Some(target);
        }
        let mut matched: Option<(&String, &Target)> = None;
        for (id, target) in &self.by_id {
            if !target.client.is_alive() {
                continue;
            }
            let hits = target.info.name.as_str().eq_ignore_ascii_case(wanted)
                || target.info.hostname.eq_ignore_ascii_case(wanted)
                || (wanted.len() >= 8 && id.starts_with(wanted));
            if hits {
                if matched.is_some() {
                    return None;
                }
                matched = Some((id, target));
            }
        }
        let (id, target) = matched.map(|(id, target)| (id.clone(), target.clone()))?;
        self.touch(&id);
        Some(target)
    }

    /// Inserts `target` under `id`, evicting the least-recently-used remote when at capacity.
    pub(super) fn insert(&mut self, id: String, target: Target) {
        if !self.by_id.contains_key(&id)
            && self.by_id.len() >= MAX_REMOTES
            && let Some(oldest) = self.order.pop_front()
        {
            let _evicted = self.by_id.remove(&oldest);
        }
        self.touch(&id);
        self.by_id.insert(id, target);
    }
}
