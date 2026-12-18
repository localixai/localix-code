//! Port trait [`ComputerPool`], resolved [`Target`] computer state, and bounded LRU
//! [`RemoteCache`] shared by stdio and remote HTTP MCP servers (S6).

use std::collections::{BTreeMap, VecDeque};
use std::pin::Pin;

use localixd_contracts::ext::machine::MachineInfoResult;

use crate::client::ClientHandle;

/// Maximum cached remote machine connections per pool (matches relay `machines_per_account`).
const MAX_REMOTES: usize = 16;

/// Boxed `Send` future returned by [`ComputerPool`] methods.
pub type PoolFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// A resolved computer ready to handle tool calls, carrying its active working directory.
#[derive(Clone, Debug)]
pub struct Target {
    /// Device id when targeting a remote machine; `None` for the local daemon.
    pub device_id: Option<String>,
    /// Initialized ACP connection handle.
    pub client: ClientHandle,
    /// Cached machine metadata (`name`, `hostname`, `os`, `home`, etc.).
    pub info: MachineInfoResult,
    /// Active working directory remembered for this computer, if set.
    pub cwd: Option<String>,
}

impl Target {
    /// Effective base directory for relative paths: active `cwd`, falling back to `home`.
    #[must_use]
    pub fn base_dir(&self) -> Option<&str> {
        self.cwd.as_deref().or(self.info.home.as_deref())
    }

    /// Computer display name when targeting a remote machine; `None` for the local daemon.
    #[must_use]
    pub fn remote_label(&self) -> Option<&str> {
        self.device_id.as_ref().map(|_| self.info.name.as_str())
    }
}

/// Abstract pool of computers and per-computer workspace context driving [`crate::DaemonTools`].
pub trait ComputerPool: Send + Sync {
    /// Resolves `computer` (or the active computer) to an initialized [`Target`].
    fn resolve(&self, computer: Option<String>) -> PoolFuture<'_, Result<Target, String>>;

    /// Resolves `computer` for `use_workspace` without overriding an explicit switch with startup
    /// defaults.
    fn resolve_for_switch(
        &self,
        computer: Option<String>,
    ) -> PoolFuture<'_, Result<Target, String>>;

    /// Commits a workspace switch (active computer, optional cwd, optional opened project root).
    fn commit_workspace(
        &self,
        device_id: Option<String>,
        cwd: Option<String>,
        opened_project: Option<String>,
    ) -> PoolFuture<'_, Result<(), String>>;

    /// Formats the list of computers accessible through this pool.
    fn list_computers(&self) -> PoolFuture<'_, Result<String, String>>;

    /// Drops a dead cached connection so the next call dials afresh.
    fn evict(&self, device_id: Option<String>);
}

/// Bounded LRU cache of live remote machine connections (S6).
#[derive(Default)]
pub struct RemoteCache {
    by_id: BTreeMap<String, Target>,
    order: VecDeque<String>,
}

impl RemoteCache {
    /// Returns the cached target for `id`, if present.
    #[must_use]
    pub fn get(&self, id: &str) -> Option<&Target> {
        self.by_id.get(id)
    }

    /// Removes `id` from the cache.
    pub fn remove(&mut self, id: &str) {
        let _removed = self.by_id.remove(id);
        self.order.retain(|seen| seen != id);
    }

    /// Marks `id` as most-recently-used.
    pub fn touch(&mut self, id: &str) {
        self.order.retain(|seen| seen != id);
        self.order.push_back(id.to_owned());
    }

    /// Finds a live cached remote matching `wanted` by exact device id or unique name/hostname/
    /// >=8-character id prefix so repeated calls skip a relay list round-trip.
    pub fn find_alive(&mut self, wanted: &str) -> Option<Target> {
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
    pub fn insert(&mut self, id: String, target: Target) {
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
