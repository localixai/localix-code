//! Single-owner actor pooling initialized ACP connections and per-computer workspace context
//! (`active_computer`, per-computer `cwd`, polite `projects/close`) over `localixd serve` and the
//! Localix relay (P2, S6).

mod dial;

use std::collections::BTreeMap;
use std::path::PathBuf;

use localixd_contracts::ext::machine::MachineInfoResult;
use serde_json::json;
use tokio::sync::{mpsc, oneshot};

use crate::log::Logger;

use super::client::ClientHandle;

/// Bounded command channel for the pool actor (S6).
const POOL_CHANNEL: usize = 64;
/// Maximum cached remote machine connections (matches relay `machines_per_account`).
const MAX_REMOTES: usize = 16;

/// Startup workspace hints from CLI flags (`--machine`, `--project`, `--cwd`), applied lazily on
/// the first tool call so `initialize` and `tools/list` never block on network or daemon startup.
#[derive(Clone, Debug, Default)]
pub(crate) struct InitialWorkspace {
    pub(crate) machine: Option<String>,
    pub(crate) project: Option<String>,
    pub(crate) cwd: Option<String>,
}

/// A resolved computer ready to handle tool calls, carrying its active working directory.
#[derive(Clone, Debug)]
pub(crate) struct Target {
    /// Device id when targeting a remote machine; `None` for this computer.
    pub(crate) device_id: Option<String>,
    /// Initialized ACP connection handle.
    pub(crate) client: ClientHandle,
    /// Cached machine metadata (`name`, `hostname`, `os`, `home`, etc.).
    pub(crate) info: MachineInfoResult,
    /// Active working directory remembered for this computer, if set.
    pub(crate) cwd: Option<String>,
}

impl Target {
    /// Effective base directory for relative paths: active `cwd`, falling back to `home`.
    #[must_use]
    pub(crate) fn base_dir(&self) -> Option<&str> {
        self.cwd.as_deref().or(self.info.home.as_deref())
    }

    /// Computer display name when targeting a remote machine; `None` for this computer.
    #[must_use]
    pub(crate) fn remote_label(&self) -> Option<&str> {
        self.device_id.as_ref().map(|_| self.info.name.as_str())
    }
}

enum PoolMsg {
    Resolve {
        computer: Option<String>,
        apply_initial: bool,
        reply: oneshot::Sender<Result<Target, String>>,
    },
    CommitWorkspace {
        device_id: Option<String>,
        cwd: Option<String>,
        opened_project: Option<String>,
        reply: oneshot::Sender<Result<(), String>>,
    },
    ListComputers {
        reply: oneshot::Sender<Result<String, String>>,
    },
    Evict {
        device_id: Option<String>,
    },
}

/// Handle to the connection pool & workspace context actor.
#[derive(Clone, Debug)]
pub(crate) struct PoolHandle {
    tx: mpsc::Sender<PoolMsg>,
}

impl PoolHandle {
    /// Spawns the pool actor for `home`.
    #[must_use]
    pub(crate) fn start(
        home: PathBuf,
        initial: InitialWorkspace,
        env: BTreeMap<String, String>,
        log: Logger,
    ) -> Self {
        let (tx, rx) = mpsc::channel(POOL_CHANNEL);
        let has_initial =
            initial.machine.is_some() || initial.project.is_some() || initial.cwd.is_some();
        let state = PoolState {
            home,
            initial: has_initial.then_some(initial),
            env,
            log,
            local: None,
            remotes: BTreeMap::new(),
            active_computer: None,
            cwds: BTreeMap::new(),
            opened: BTreeMap::new(),
        };
        tokio::spawn(state.run(rx));
        Self { tx }
    }

    async fn ask<T>(
        &self,
        build: impl FnOnce(oneshot::Sender<Result<T, String>>) -> PoolMsg,
    ) -> Result<T, String> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(build(reply))
            .await
            .map_err(|_closed| "localixd mcp pool stopped".to_owned())?;
        rx.await
            .map_err(|_closed| "localixd mcp pool stopped".to_owned())?
    }

    /// Resolves `computer` (or the active computer), applying lazy startup flags first.
    pub(crate) async fn resolve(&self, computer: Option<String>) -> Result<Target, String> {
        self.ask(|reply| PoolMsg::Resolve {
            computer,
            apply_initial: true,
            reply,
        })
        .await
    }

    /// Resolves `computer` for `use_workspace`, skipping lazy startup project/cwd when switching.
    pub(crate) async fn resolve_for_switch(
        &self,
        computer: Option<String>,
    ) -> Result<Target, String> {
        self.ask(|reply| PoolMsg::Resolve {
            computer,
            apply_initial: false,
            reply,
        })
        .await
    }

    /// Commits a workspace switch (active computer, optional cwd, optional opened project root).
    pub(crate) async fn commit_workspace(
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

    /// Lists this computer and all connected remote computers of the signed-in account.
    pub(crate) async fn list_computers(&self) -> Result<String, String> {
        self.ask(|reply| PoolMsg::ListComputers { reply }).await
    }

    /// Drops a dead cached connection so the next call dials afresh.
    pub(crate) fn evict(&self, device_id: Option<String>) {
        let _full = self.tx.try_send(PoolMsg::Evict { device_id });
    }
}

struct PoolState {
    home: PathBuf,
    initial: Option<InitialWorkspace>,
    env: BTreeMap<String, String>,
    log: Logger,
    local: Option<Target>,
    remotes: BTreeMap<String, Target>,
    active_computer: Option<String>,
    cwds: BTreeMap<Option<String>, String>,
    opened: BTreeMap<Option<String>, String>,
}

impl PoolState {
    async fn run(mut self, mut rx: mpsc::Receiver<PoolMsg>) {
        while let Some(msg) = rx.recv().await {
            match msg {
                PoolMsg::Resolve {
                    computer,
                    apply_initial,
                    reply,
                } => {
                    let result = self.resolve(computer, apply_initial).await;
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
                PoolMsg::ListComputers { reply } => {
                    let result = self.list_computers().await;
                    let _gone = reply.send(result);
                }
                PoolMsg::Evict { device_id } => match device_id {
                    None => self.local = None,
                    Some(id) => {
                        let _removed = self.remotes.remove(&id);
                    }
                },
            }
        }
    }

    fn commit_workspace(
        &mut self,
        device_id: Option<&str>,
        cwd: Option<String>,
        opened_project: Option<String>,
    ) {
        self.initial = None;
        let key = device_id.map(str::to_owned);
        self.active_computer.clone_from(&key);
        if let Some(dir) = cwd {
            self.cwds.insert(key.clone(), dir);
        }
        if let Some(root) = opened_project {
            let previous = self.opened.insert(key, root.clone());
            if let Some(old_root) = previous
                && old_root != root
                && let Some(target) = self.cached_target(device_id)
            {
                target
                    .client
                    .fire("_ai.localix/projects/close", json!({ "path": old_root }));
            }
        }
    }

    fn cached_target(&self, device_id: Option<&str>) -> Option<&Target> {
        match device_id {
            None => self.local.as_ref(),
            Some(id) => self.remotes.get(id),
        }
    }

    fn with_cwd(&self, mut target: Target) -> Target {
        target.cwd = self.cwds.get(&target.device_id).cloned();
        target
    }

    async fn apply_initial(&mut self) -> Result<(), String> {
        let Some(init) = self.initial.take() else {
            return Ok(());
        };
        let target = self.resolve_machine(init.machine).await?;
        let device_id = target.device_id.clone();
        self.active_computer.clone_from(&device_id);
        let (chosen, opened) = dial::resolve_initial_dir(&target, init.project, init.cwd).await?;
        if let Some(root) = opened {
            self.opened.insert(device_id.clone(), root);
        }
        if let Some(dir) = chosen {
            self.cwds.insert(device_id, dir);
        }
        Ok(())
    }

    async fn resolve(
        &mut self,
        asked: Option<String>,
        apply_initial: bool,
    ) -> Result<Target, String> {
        if apply_initial && self.initial.is_some() {
            self.apply_initial().await?;
        } else if !apply_initial && asked.is_none() {
            if let Some(machine) = self.initial.as_mut().and_then(|init| init.machine.take()) {
                let target = self.resolve_machine(Some(machine)).await?;
                self.active_computer.clone_from(&target.device_id);
            }
            self.initial = None;
        }
        let target = match asked {
            Some(name) => self.resolve_machine(Some(name)).await?,
            None => match self.active_computer.clone() {
                None => self.ensure_local().await?,
                Some(id) => self.resolve_machine(Some(id)).await?,
            },
        };
        Ok(self.with_cwd(target))
    }

    async fn ensure_local(&mut self) -> Result<Target, String> {
        if let Some(target) = &self.local
            && target.client.is_alive()
        {
            return Ok(target.clone());
        }
        let target = dial::dial_local(&self.home, &self.env, self.log).await?;
        self.local = Some(target.clone());
        Ok(target)
    }

    async fn resolve_machine(&mut self, asked: Option<String>) -> Result<Target, String> {
        let local = self.ensure_local().await?;
        let Some(name) = asked else {
            return Ok(local);
        };
        if dial::matches_local(&name, &local.info) {
            return Ok(local);
        }
        let machines = dial::remote_machines(&local.client).await?;
        let picked = dial::pick_machine(&name, &machines, &local.info)?;
        let id = picked.device.as_str().to_owned();
        if let Some(cached) = self.remotes.get(&id)
            && cached.client.is_alive()
        {
            return Ok(cached.clone());
        }
        let target = dial::dial_remote(&self.home, &id, &picked.name).await?;
        if self.remotes.len() >= MAX_REMOTES
            && let Some(oldest) = self.remotes.keys().next().cloned()
        {
            let _evicted = self.remotes.remove(&oldest);
        }
        self.remotes.insert(id, target.clone());
        Ok(target)
    }

    async fn list_computers(&mut self) -> Result<String, String> {
        let local = self.ensure_local().await?;
        let remotes = dial::remote_machines(&local.client).await;
        Ok(dial::format_computers(
            &local.info,
            remotes,
            self.active_computer.as_deref(),
            &self.cwds,
        ))
    }
}
