//! Per-account single-owner actor pooling E2E `Noise_IK` computer connections and active
//! workspace state (`active_computer`, per-computer `cwd`, polite `projects/close`).

use std::collections::BTreeMap;

use localixd_contracts::relay::RelayUrl;
use localixd_http::Client as HttpClient;
use localixd_mcp_runner::{Patches, RemoteCache, Target};
use serde_json::json;
use tokio::sync::{mpsc, oneshot};

use crate::relay_dial::{
    RelayComputer, SETUP_GUIDE, ServerKeys, dial_computer, format_computers, list_computers,
    pick_computer,
};

/// Bounded mailbox depth per account pool actor (S6).
const POOL_CHANNEL: usize = 64;

enum PoolMsg {
    Resolve {
        computer: Option<String>,
        token: String,
        reply: oneshot::Sender<Result<Target, String>>,
    },
    CommitWorkspace {
        device_id: Option<String>,
        cwd: Option<String>,
        opened_project: Option<String>,
        reply: oneshot::Sender<Result<(), String>>,
    },
    ListComputers {
        token: String,
        reply: oneshot::Sender<Result<String, String>>,
    },
    Evict {
        device_id: Option<String>,
    },
}

/// Handle to one account's relay connection and workspace pool.
#[derive(Clone)]
pub(super) struct RelayPoolHandle {
    tx: mpsc::Sender<PoolMsg>,
    pub(super) patches: Patches,
}

impl RelayPoolHandle {
    pub(super) fn start(
        relay: RelayUrl,
        http: HttpClient,
        keys: ServerKeys,
        patches: Patches,
    ) -> Self {
        let (tx, rx) = mpsc::channel(POOL_CHANNEL);
        let state = RelayPoolState {
            relay,
            http,
            keys,
            remotes: RemoteCache::default(),
            active_computer: None,
            cwds: BTreeMap::new(),
            opened: BTreeMap::new(),
        };
        tokio::spawn(state.run(rx));
        Self { tx, patches }
    }

    async fn ask<T>(
        &self,
        build: impl FnOnce(oneshot::Sender<Result<T, String>>) -> PoolMsg,
    ) -> Result<T, String> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(build(reply))
            .await
            .map_err(|_closed| "code-mcp account pool stopped".to_owned())?;
        rx.await
            .map_err(|_closed| "code-mcp account pool stopped".to_owned())?
    }

    pub(super) async fn resolve(
        &self,
        computer: Option<String>,
        token: String,
    ) -> Result<Target, String> {
        self.ask(|reply| PoolMsg::Resolve {
            computer,
            token,
            reply,
        })
        .await
    }

    pub(super) async fn commit_workspace(
        &self,
        device_id: Option<String>,
        cwd: Option<String>,
        opened_project: Option<String>,
    ) -> Result<(), String> {
        self.ask(|reply| PoolMsg::CommitWorkspace {
            device_id,
            cwd,
            opened_project,
            reply,
        })
        .await
    }

    pub(super) async fn list_computers(&self, token: String) -> Result<String, String> {
        self.ask(|reply| PoolMsg::ListComputers { token, reply })
            .await
    }

    pub(super) fn evict(&self, device_id: Option<String>) {
        let _full = self.tx.try_send(PoolMsg::Evict { device_id });
    }
}

struct RelayPoolState {
    relay: RelayUrl,
    http: HttpClient,
    keys: ServerKeys,
    remotes: RemoteCache,
    active_computer: Option<String>,
    cwds: BTreeMap<Option<String>, String>,
    opened: BTreeMap<Option<String>, String>,
}

impl RelayPoolState {
    async fn run(mut self, mut rx: mpsc::Receiver<PoolMsg>) {
        while let Some(msg) = rx.recv().await {
            match msg {
                PoolMsg::Resolve {
                    computer,
                    token,
                    reply,
                } => {
                    let result = self.resolve(computer, &token).await;
                    let _gone = reply.send(result);
                }
                PoolMsg::CommitWorkspace {
                    device_id,
                    cwd,
                    opened_project,
                    reply,
                } => {
                    self.commit_workspace(device_id.as_deref(), cwd, opened_project);
                    let _gone = reply.send(Ok(()));
                }
                PoolMsg::ListComputers { token, reply } => {
                    let result = self.list_computers(&token).await;
                    let _gone = reply.send(result);
                }
                PoolMsg::Evict { device_id } => {
                    if let Some(id) = device_id {
                        self.remotes.remove(&id);
                    }
                }
            }
        }
    }

    fn commit_workspace(
        &mut self,
        device_id: Option<&str>,
        cwd: Option<String>,
        opened_project: Option<String>,
    ) {
        let key = device_id.map(str::to_owned);
        self.active_computer.clone_from(&key);
        if let Some(dir) = cwd {
            self.cwds.insert(key.clone(), dir);
        }
        if let Some(root) = opened_project {
            let previous = self.opened.insert(key, root.clone());
            if let Some(old_root) = previous
                && old_root != root
                && let Some(id) = device_id
                && let Some(target) = self.remotes.get(id)
            {
                target
                    .client
                    .fire("_ai.localix/projects/close", json!({ "path": old_root }));
            }
        }
    }

    fn with_cwd(&self, mut target: Target) -> Target {
        target.cwd = self.cwds.get(&target.device_id).cloned();
        target
    }

    async fn resolve(&mut self, asked: Option<String>, token: &str) -> Result<Target, String> {
        let wanted = asked.or_else(|| self.active_computer.clone());
        if let Some(name) = wanted {
            return self.resolve_named(&name, token).await;
        }
        let computers = list_computers(&self.http, &self.relay, token).await?;
        let reachable: Vec<_> = computers.iter().filter(|c| c.is_reachable()).collect();
        match reachable.as_slice() {
            [only] => {
                let id = only.device.clone();
                let target = self.dial_or_reuse(only, token).await?;
                self.active_computer = Some(id);
                Ok(self.with_cwd(target))
            }
            [] => Err(no_reachable_error(&computers)),
            many => {
                let names: Vec<String> = many
                    .iter()
                    .map(|c| format!("{} ({})", c.name, c.device))
                    .collect();
                Err(format!(
                    "several computers are online; call `workspace(action=\"computers\")`, pass \
                     `computer`, or call `workspace(action=\"use\")`: {}",
                    names.join(", ")
                ))
            }
        }
    }

    async fn resolve_named(&mut self, wanted: &str, token: &str) -> Result<Target, String> {
        if let Some(cached) = self.remotes.find_alive(wanted) {
            return Ok(self.with_cwd(cached));
        }
        let computers = list_computers(&self.http, &self.relay, token).await?;
        let picked = pick_computer(wanted, &computers)?;
        let target = self.dial_or_reuse(picked, token).await?;
        Ok(self.with_cwd(target))
    }

    async fn dial_or_reuse(
        &mut self,
        computer: &RelayComputer,
        token: &str,
    ) -> Result<Target, String> {
        if let Some(cached) = self.remotes.get(&computer.device)
            && cached.client.is_alive()
        {
            let target = cached.clone();
            self.remotes.touch(&computer.device);
            return Ok(target);
        }
        let target = dial_computer(&self.relay, &self.keys, token, computer).await?;
        self.remotes.insert(computer.device.clone(), target.clone());
        Ok(target)
    }

    async fn list_computers(&self, token: &str) -> Result<String, String> {
        let computers = list_computers(&self.http, &self.relay, token).await?;
        Ok(format_computers(
            &computers,
            self.active_computer.as_deref(),
            &self.cwds,
        ))
    }
}

fn no_reachable_error(computers: &[RelayComputer]) -> String {
    if computers.is_empty() {
        return SETUP_GUIDE.to_owned();
    }
    if computers
        .iter()
        .any(|c| c.online && c.admission != "account")
    {
        return "your online computer uses trust-log admission; set `admission = \"account\"` \
                under `[relay]` in ~/.localixd/daemon.toml and restart localixd for remote MCP \
                access"
            .to_owned();
    }
    if computers.iter().any(|c| !c.remote) {
        return "none of your computers are reachable because Remote Access is turned off; run \
                `localixd remote on` on your computer (or turn on Remote Access in Localix Code -> \
                Settings -> Computers), then call `workspace(action=\"computers\")` again"
            .to_owned();
    }
    "none of your linked computers are online right now; open Localix Code or run `localixd \
     serve` on a computer (check with `localixd remote status`), then try again"
        .to_owned()
}
