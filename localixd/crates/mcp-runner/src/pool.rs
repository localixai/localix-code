//! Port trait [`ComputerPool`], resolved [`Target`] computer state, and bounded LRU
//! [`RemoteCache`] shared by stdio and remote HTTP MCP servers (S6).

use std::collections::{BTreeMap, VecDeque};
use std::pin::Pin;

use localixd_contracts::access::PathFlavor;
use localixd_contracts::ext::machine::MachineInfoResult;

use crate::client::ClientHandle;
use crate::patches::Patches;
use crate::paths;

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

    /// How this computer writes its paths, by the system it says it runs.
    pub(crate) fn paths(&self) -> PathFlavor {
        if self.info.os == "win32" {
            PathFlavor::Windows
        } else {
            PathFlavor::Posix
        }
    }

    /// A path an agent gave, absolute on this computer ([`paths::resolve`]).
    pub(crate) fn resolve_path(&self, raw: &str) -> Result<String, String> {
        let home = self.info.home.as_deref();
        paths::resolve(self.paths(), raw, self.base_dir(), home)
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

    /// Resolves `computer` for `workspace(action="use")` without overriding an explicit switch with startup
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

    /// The patches this pool's computers are being changed by.
    fn patches(&self) -> &Patches;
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

    /// The live cached remote whose device id is exactly `id`. A name, a host name or the start
    /// of an id is resolved through the account's list: what a computer says of itself chooses no
    /// computer, and two of one name are told apart by the person.
    pub fn find_alive(&mut self, id: &str) -> Option<Target> {
        let target = self
            .by_id
            .get(id)
            .filter(|cached| cached.client.is_alive())
            .cloned()?;
        self.touch(id);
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

#[cfg(test)]
mod tests {
    use super::RemoteCache;
    use crate::testing::{connected, target};

    #[tokio::test]
    async fn a_live_connection_is_found_by_its_own_device_id_never_by_what_it_says_of_itself() {
        let (client, _computer) = connected().await;
        let mut cache = RemoteCache::default();
        let named = target(client, "device-a-0001", ("mini", "device-b-0002"));
        cache.insert("device-a-0001".to_owned(), named);
        assert!(cache.find_alive("mini").is_none(), "its name");
        assert!(
            cache.find_alive("device-b-0002").is_none(),
            "another's device id given as its host name"
        );
        assert!(cache.find_alive("device-a").is_none(), "a start of its id");
        let found = cache.find_alive("device-a-0001").unwrap();
        assert_eq!(found.device_id.as_deref(), Some("device-a-0001"));
    }

    #[tokio::test]
    async fn a_dead_connection_is_not_found_by_its_id() {
        let (client, computer) = connected().await;
        let mut cache = RemoteCache::default();
        cache.insert(
            "device-a".to_owned(),
            target(client.clone(), "device-a", ("mini", "mini.local")),
        );
        drop(computer);
        while client.is_alive() {
            tokio::task::yield_now().await;
        }
        assert!(cache.find_alive("device-a").is_none());
    }
}
