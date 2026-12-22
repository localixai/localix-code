//! Bounded LRU registry of per-account relay connection pools (P2, S6) and per-request
//! [`ComputerPool`] views carrying each caller's verified bearer token.

mod account;

use std::collections::{BTreeMap, VecDeque};

use localixd_contracts::relay::RelayUrl;
use localixd_http::Client as HttpClient;
use localixd_mcp_runner::{ComputerPool, Patches, PoolFuture, Target};
use tokio::sync::{mpsc, oneshot};

use crate::relay_dial::ServerKeys;
use account::RelayPoolHandle;

/// Maximum concurrent per-account pools kept in memory (S6).
const MAX_ACCOUNTS: usize = 256;
/// Bounded mailbox depth for the registry actor (S6).
const REGISTRY_CHANNEL: usize = 64;

/// An account's pool asked of the registry, made when it has none.
struct Wanted {
    account: String,
    reply: oneshot::Sender<RelayPoolHandle>,
}

/// Bounded LRU registry mapping each authenticated account (`sub`) to its relay connection pool.
#[derive(Clone)]
pub(crate) struct AccountPools {
    tx: mpsc::Sender<Wanted>,
    /// Those of every account, one whose pool was let go too.
    patches: Patches,
}

impl AccountPools {
    /// Spawns the account-pool registry actor.
    #[must_use]
    pub(crate) fn start(relay: RelayUrl, http: HttpClient, keys: ServerKeys) -> Self {
        let (tx, rx) = mpsc::channel(REGISTRY_CHANNEL);
        let patches = Patches::default();
        tokio::spawn(run_registry(relay, http, keys, patches.clone(), rx));
        Self { tx, patches }
    }

    /// The patches of every account's computers.
    pub(crate) const fn patches(&self) -> &Patches {
        &self.patches
    }

    /// Returns a [`ComputerPool`] bound to `account`'s pool and this request's fresh bearer `token`.
    pub(crate) async fn for_request(&self, account: &str, token: &str) -> RequestPool {
        let (reply, rx) = oneshot::channel();
        let _sent = self
            .tx
            .send(Wanted {
                account: account.to_owned(),
                reply,
            })
            .await;
        let handle = rx.await.ok();
        let patches = handle.as_ref().map(|handle| handle.patches.clone());
        RequestPool {
            handle,
            patches: patches.unwrap_or_else(|| self.patches.beside()),
            token: token.to_owned(),
        }
    }
}

async fn run_registry(
    relay: RelayUrl,
    http: HttpClient,
    keys: ServerKeys,
    patches: Patches,
    mut rx: mpsc::Receiver<Wanted>,
) {
    let mut pools: BTreeMap<String, RelayPoolHandle> = BTreeMap::new();
    let mut order: VecDeque<String> = VecDeque::new();
    while let Some(Wanted { account, reply }) = rx.recv().await {
        let handle = if let Some(existing) = pools.get(&account) {
            order.retain(|seen| seen != &account);
            order.push_back(account);
            existing.clone()
        } else {
            if pools.len() >= MAX_ACCOUNTS
                && let Some(oldest) = order.pop_front()
            {
                let _evicted = pools.remove(&oldest);
            }
            let fresh =
                RelayPoolHandle::start(relay.clone(), http.clone(), keys.clone(), patches.beside());
            order.push_back(account.clone());
            pools.insert(account, fresh.clone());
            fresh
        };
        let _gone = reply.send(handle);
    }
}

/// Per-request [`ComputerPool`] view carrying the caller's verified bearer token.
pub(crate) struct RequestPool {
    handle: Option<RelayPoolHandle>,
    patches: Patches,
    token: String,
}

impl RequestPool {
    /// The account's pool, or why there is none.
    fn handle(&self) -> Result<&RelayPoolHandle, String> {
        self.handle
            .as_ref()
            .ok_or_else(|| "code-mcp pool stopped".to_owned())
    }
}

impl ComputerPool for RequestPool {
    fn resolve(&self, computer: Option<String>) -> PoolFuture<'_, Result<Target, String>> {
        Box::pin(async move { self.handle()?.resolve(computer, self.token.clone()).await })
    }

    fn resolve_for_switch(
        &self,
        computer: Option<String>,
    ) -> PoolFuture<'_, Result<Target, String>> {
        self.resolve(computer)
    }

    fn commit_workspace(
        &self,
        device_id: Option<String>,
        cwd: Option<String>,
        opened_project: Option<String>,
    ) -> PoolFuture<'_, Result<(), String>> {
        Box::pin(async move {
            self.handle()?
                .commit_workspace(device_id, cwd, opened_project)
                .await
        })
    }

    fn list_computers(&self) -> PoolFuture<'_, Result<String, String>> {
        Box::pin(async move { self.handle()?.list_computers(self.token.clone()).await })
    }

    fn evict(&self, device_id: Option<String>) {
        if let Some(handle) = &self.handle {
            handle.evict(device_id);
        }
    }

    fn patches(&self) -> &Patches {
        &self.patches
    }
}
