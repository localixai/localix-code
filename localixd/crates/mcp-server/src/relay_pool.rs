//! Bounded LRU registry of per-account relay connection pools (P2, S6) and per-request
//! [`ComputerPool`] views carrying each caller's verified bearer token.

mod account;

use std::collections::{BTreeMap, VecDeque};

use localixd_contracts::relay::RelayUrl;
use localixd_http::Client as HttpClient;
use localixd_mcp_runner::{ComputerPool, PoolFuture, Target};
use tokio::sync::{mpsc, oneshot};

use crate::relay_dial::ServerKeys;
use account::RelayPoolHandle;

/// Maximum concurrent per-account pools kept in memory (S6).
const MAX_ACCOUNTS: usize = 256;
/// Bounded mailbox depth for the registry actor (S6).
const REGISTRY_CHANNEL: usize = 64;

enum RegistryMsg {
    GetOrCreate {
        account: String,
        reply: oneshot::Sender<RelayPoolHandle>,
    },
}

/// Bounded LRU registry mapping each authenticated account (`sub`) to its relay connection pool.
#[derive(Clone)]
pub(crate) struct AccountPools {
    tx: mpsc::Sender<RegistryMsg>,
}

impl AccountPools {
    /// Spawns the account-pool registry actor.
    #[must_use]
    pub(crate) fn start(relay: RelayUrl, http: HttpClient, keys: ServerKeys) -> Self {
        let (tx, rx) = mpsc::channel(REGISTRY_CHANNEL);
        tokio::spawn(run_registry(relay, http, keys, rx));
        Self { tx }
    }

    /// Returns a [`ComputerPool`] bound to `account`'s pool and this request's fresh bearer `token`.
    pub(crate) async fn for_request(&self, account: &str, token: &str) -> RequestPool {
        let (reply, rx) = oneshot::channel();
        let _sent = self
            .tx
            .send(RegistryMsg::GetOrCreate {
                account: account.to_owned(),
                reply,
            })
            .await;
        let handle = rx.await.ok();
        RequestPool {
            handle,
            token: token.to_owned(),
        }
    }
}

async fn run_registry(
    relay: RelayUrl,
    http: HttpClient,
    keys: ServerKeys,
    mut rx: mpsc::Receiver<RegistryMsg>,
) {
    let mut pools: BTreeMap<String, RelayPoolHandle> = BTreeMap::new();
    let mut order: VecDeque<String> = VecDeque::new();
    while let Some(RegistryMsg::GetOrCreate { account, reply }) = rx.recv().await {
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
            let fresh = RelayPoolHandle::start(relay.clone(), http.clone(), keys.clone());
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
    token: String,
}

impl ComputerPool for RequestPool {
    fn resolve(&self, computer: Option<String>) -> PoolFuture<'_, Result<Target, String>> {
        Box::pin(async move {
            let handle = self
                .handle
                .as_ref()
                .ok_or_else(|| "code-mcp pool stopped".to_owned())?;
            handle.resolve(computer, self.token.clone()).await
        })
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
            let handle = self
                .handle
                .as_ref()
                .ok_or_else(|| "code-mcp pool stopped".to_owned())?;
            handle
                .commit_workspace(device_id, cwd, opened_project)
                .await
        })
    }

    fn list_computers(&self) -> PoolFuture<'_, Result<String, String>> {
        Box::pin(async move {
            let handle = self
                .handle
                .as_ref()
                .ok_or_else(|| "code-mcp pool stopped".to_owned())?;
            handle.list_computers(self.token.clone()).await
        })
    }

    fn evict(&self, device_id: Option<String>) {
        if let Some(handle) = &self.handle {
            handle.evict(device_id);
        }
    }
}
