//! Single-owner actor pooling initialized ACP connections and per-computer workspace context
//! (`active_computer`, per-computer `cwd`, polite `projects/close`) over `localixd serve` and the
//! Localix relay (P2, S6).

mod dial;

use std::collections::BTreeMap;
use std::path::PathBuf;

use localixd_mcp_runner::{
    ComputerPool, Patches, PoolFuture, RemoteCache, Target, resolve_initial_dir,
};
use serde_json::json;
use tokio::sync::{mpsc, oneshot};

use crate::log::Logger;

/// Bounded command channel for the pool actor (S6).
const POOL_CHANNEL: usize = 64;

/// Startup workspace hints from CLI flags (`--machine`, `--project`, `--cwd`), applied lazily on
/// the first tool call so `initialize` and `tools/list` never block on network or daemon startup.
#[derive(Clone, Debug, Default)]
pub(crate) struct InitialWorkspace {
    pub(crate) machine: Option<String>,
    pub(crate) project: Option<String>,
    pub(crate) cwd: Option<String>,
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

/// Handle to the local-socket + relay connection pool actor.
#[derive(Clone, Debug)]
pub(crate) struct PoolHandle {
    tx: mpsc::Sender<PoolMsg>,
    patches: Patches,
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
            remotes: RemoteCache::default(),
            active_computer: None,
            cwds: BTreeMap::new(),
            opened: BTreeMap::new(),
        };
        tokio::spawn(state.run(rx));
        let patches = Patches::default();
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
            .map_err(|_closed| "localixd mcp pool stopped".to_owned())?;
        rx.await
            .map_err(|_closed| "localixd mcp pool stopped".to_owned())?
    }
}

impl ComputerPool for PoolHandle {
    fn resolve(&self, computer: Option<String>) -> PoolFuture<'_, Result<Target, String>> {
        Box::pin(self.ask(|reply| PoolMsg::Resolve {
            computer,
            apply_initial: true,
            reply,
        }))
    }

    fn resolve_for_switch(
        &self,
        computer: Option<String>,
    ) -> PoolFuture<'_, Result<Target, String>> {
        Box::pin(self.ask(|reply| PoolMsg::Resolve {
            computer,
            apply_initial: false,
            reply,
        }))
    }

    fn commit_workspace(
        &self,
        device_id: Option<String>,
        cwd: Option<String>,
        opened_project: Option<String>,
    ) -> PoolFuture<'_, Result<(), String>> {
        Box::pin(self.ask(|reply| PoolMsg::CommitWorkspace {
            device_id,
            cwd,
            opened_project,
            reply,
        }))
    }

    fn list_computers(&self) -> PoolFuture<'_, Result<String, String>> {
        Box::pin(self.ask(|reply| PoolMsg::ListComputers { reply }))
    }

    fn evict(&self, device_id: Option<String>) {
        let _full = self.tx.try_send(PoolMsg::Evict { device_id });
    }

    fn patches(&self) -> &Patches {
        &self.patches
    }
}

struct PoolState {
    home: PathBuf,
    initial: Option<InitialWorkspace>,
    env: BTreeMap<String, String>,
    log: Logger,
    local: Option<Target>,
    remotes: RemoteCache,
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
                    Some(id) => self.remotes.remove(&id),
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
        let Some(init) = self.initial.clone() else {
            return Ok(());
        };
        let target = self.resolve_machine(init.machine).await?;
        let device_id = target.device_id.clone();
        let (chosen, opened) = resolve_initial_dir(&target, init.project, init.cwd).await?;
        self.initial = None;
        self.active_computer.clone_from(&device_id);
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
            if let Some(machine) = self.initial.as_ref().and_then(|init| init.machine.clone()) {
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
        if let Some(cached) = self.remotes.find_alive(&name) {
            return Ok(cached);
        }
        let machines = dial::remote_machines(&local.client).await?;
        let picked = dial::pick_machine(&name, &machines, &local.info)?;
        let id = picked.device.as_str().to_owned();
        if let Some(cached) = self.remotes.get(&id)
            && cached.client.is_alive()
        {
            let target = cached.clone();
            self.remotes.touch(&id);
            return Ok(target);
        }
        let target = dial::dial_remote(&self.home, &id, &picked.name).await?;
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
