//! Single-owner actor pooling initialized ACP connections to the local `localixd serve` and to
//! remote machines reached end-to-end encrypted through the Localix relay (P2, S6).

use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::path::PathBuf;

use localixd_contracts::ext::machine::MachineInfoResult;
use localixd_contracts::ext::machines::{AccountMachine, MachinesListResult};
use localixd_transport::{CLIENT_MESSAGE_BYTES, Socket};
use serde_json::json;
use tokio::sync::{mpsc, oneshot};

use crate::log::Logger;

use super::client::ClientHandle;

/// Bounded command channel for the pool actor (S6).
const POOL_CHANNEL: usize = 64;
/// Maximum cached remote machine connections (matches relay `machines_per_account`).
const MAX_REMOTES: usize = 16;

/// A resolved computer ready to handle tool calls.
#[derive(Clone, Debug)]
pub(crate) struct Target {
    /// Device id when targeting a remote machine; `None` for this computer.
    pub(crate) device_id: Option<String>,
    /// Initialized ACP connection handle.
    pub(crate) client: ClientHandle,
    /// Cached machine metadata (`name`, `hostname`, `os`, `home`, etc.).
    pub(crate) info: MachineInfoResult,
}

enum PoolMsg {
    Resolve {
        computer: Option<String>,
        reply: oneshot::Sender<Result<Target, String>>,
    },
    ListComputers {
        reply: oneshot::Sender<Result<String, String>>,
    },
    Evict {
        device_id: Option<String>,
    },
}

/// Handle to the connection pool actor.
#[derive(Clone, Debug)]
pub(crate) struct PoolHandle {
    tx: mpsc::Sender<PoolMsg>,
}

impl PoolHandle {
    /// Spawns the pool actor for `home`.
    #[must_use]
    pub(crate) fn start(
        home: PathBuf,
        default_machine: Option<String>,
        env: BTreeMap<String, String>,
        log: Logger,
    ) -> Self {
        let (tx, rx) = mpsc::channel(POOL_CHANNEL);
        let state = PoolState {
            home,
            default_machine,
            env,
            log,
            local: None,
            remotes: BTreeMap::new(),
        };
        tokio::spawn(state.run(rx));
        Self { tx }
    }

    /// Resolves `computer` (or the configured default) to a connected [`Target`].
    pub(crate) async fn resolve(&self, computer: Option<String>) -> Result<Target, String> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(PoolMsg::Resolve { computer, reply })
            .await
            .map_err(|_closed| "localixd mcp pool stopped".to_owned())?;
        rx.await
            .map_err(|_closed| "localixd mcp pool stopped".to_owned())?
    }

    /// Lists this computer and all connected remote computers of the signed-in account.
    pub(crate) async fn list_computers(&self) -> Result<String, String> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(PoolMsg::ListComputers { reply })
            .await
            .map_err(|_closed| "localixd mcp pool stopped".to_owned())?;
        rx.await
            .map_err(|_closed| "localixd mcp pool stopped".to_owned())?
    }

    /// Drops a dead cached connection so the next call dials afresh.
    pub(crate) fn evict(&self, device_id: Option<String>) {
        let _full = self.tx.try_send(PoolMsg::Evict { device_id });
    }
}

struct PoolState {
    home: PathBuf,
    default_machine: Option<String>,
    env: BTreeMap<String, String>,
    log: Logger,
    local: Option<Target>,
    remotes: BTreeMap<String, Target>,
}

impl PoolState {
    async fn run(mut self, mut rx: mpsc::Receiver<PoolMsg>) {
        while let Some(msg) = rx.recv().await {
            match msg {
                PoolMsg::Resolve { computer, reply } => {
                    let result = self.resolve(computer).await;
                    let _gone = reply.send(result);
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

    async fn ensure_local(&mut self) -> Result<Target, String> {
        if let Some(target) = &self.local
            && target.client.is_alive()
        {
            return Ok(target.clone());
        }
        let socket = self.home.join("daemon.sock");
        let lines = crate::autostart::reach(
            &self.home,
            &socket,
            crate::autostart::LOCAL_URL,
            &self.env,
            self.log,
        )
        .await
        .ok_or_else(|| "could not reach or start localixd serve".to_owned())?;
        let client = ClientHandle::connect(lines)
            .await
            .map_err(|error| format!("localixd handshake failed: {}", error.message))?;
        let info: MachineInfoResult = client
            .call_typed("_ai.localix/machine/info", json!({}))
            .await
            .map_err(|error| format!("could not read local machine info: {}", error.message))?;
        let target = Target {
            device_id: None,
            client,
            info,
        };
        self.local = Some(target.clone());
        Ok(target)
    }

    async fn resolve(&mut self, asked: Option<String>) -> Result<Target, String> {
        let local = self.ensure_local().await?;
        let wanted = asked.or_else(|| self.default_machine.clone());
        let Some(name) = wanted else {
            return Ok(local);
        };
        if matches_local(&name, &local.info) {
            return Ok(local);
        }
        let machines = self.remote_machines(&local.client).await?;
        let picked = pick_machine(&name, &machines, &local.info)?;
        let id = picked.device.as_str().to_owned();
        if let Some(cached) = self.remotes.get(&id)
            && cached.client.is_alive()
        {
            return Ok(cached.clone());
        }
        self.dial_remote(&id, &picked.name).await
    }

    async fn dial_remote(&mut self, device_id: &str, name: &str) -> Result<Target, String> {
        let socket = self.home.join("daemon.sock");
        let url = format!("{}?machine={device_id}", crate::autostart::LOCAL_URL);
        let lines = Socket::connect_to(&socket, &url, CLIENT_MESSAGE_BYTES)
            .await
            .map_err(|error| format!("could not reach `{name}` through localixd: {error}"))?;
        let client = ClientHandle::connect(lines)
            .await
            .map_err(|error| format!("could not connect to `{name}`: {}", error.message))?;
        let info: MachineInfoResult = client
            .call_typed("_ai.localix/machine/info", json!({}))
            .await
            .map_err(|error| format!("could not read info of `{name}`: {}", error.message))?;
        if self.remotes.len() >= MAX_REMOTES
            && let Some(oldest) = self.remotes.keys().next().cloned()
        {
            let _evicted = self.remotes.remove(&oldest);
        }
        let target = Target {
            device_id: Some(device_id.to_owned()),
            client,
            info,
        };
        self.remotes.insert(device_id.to_owned(), target.clone());
        Ok(target)
    }

    async fn remote_machines(&self, local: &ClientHandle) -> Result<Vec<AccountMachine>, String> {
        let result: MachinesListResult = local
            .call_typed("_ai.localix/machines/list", json!({}))
            .await
            .map_err(|error| error.message)?;
        Ok(result.machines)
    }

    async fn list_computers(&mut self) -> Result<String, String> {
        let local = self.ensure_local().await?;
        let mut out = String::new();
        let _infallible = writeln!(
            out,
            "{} ({}) — this computer (hostname: {})",
            local.info.name.as_str(),
            local.info.os,
            local.info.hostname
        );
        match self.remote_machines(&local.client).await {
            Ok(machines) if machines.is_empty() => {
                out.push_str("No other computers of this account are online right now.");
            }
            Ok(machines) => {
                for machine in machines {
                    let _infallible = writeln!(
                        out,
                        "{} — online (hostname: {}, id: {}, localixd {})",
                        machine.name, machine.hostname, machine.device, machine.version
                    );
                }
                if out.ends_with('\n') {
                    let _popped = out.pop();
                }
            }
            Err(why) => {
                let _infallible = write!(out, "Other computers unavailable: {why}");
            }
        }
        Ok(out)
    }
}

fn matches_local(wanted: &str, info: &MachineInfoResult) -> bool {
    wanted.eq_ignore_ascii_case("local")
        || wanted.eq_ignore_ascii_case("this")
        || wanted.eq_ignore_ascii_case(info.name.as_str())
        || wanted.eq_ignore_ascii_case(&info.hostname)
}

fn pick_machine<'a>(
    wanted: &str,
    machines: &'a [AccountMachine],
    local: &MachineInfoResult,
) -> Result<&'a AccountMachine, String> {
    if let Some(exact) = machines.iter().find(|m| m.device.as_str() == wanted) {
        return Ok(exact);
    }
    let by_name: Vec<&AccountMachine> = machines
        .iter()
        .filter(|m| {
            m.name.eq_ignore_ascii_case(wanted)
                || m.hostname.eq_ignore_ascii_case(wanted)
                || (wanted.len() >= 8 && m.device.as_str().starts_with(wanted))
        })
        .collect();
    match by_name.as_slice() {
        [one] => Ok(one),
        [] => {
            let mut names = vec![format!("{} (this computer)", local.name.as_str())];
            names.extend(
                machines
                    .iter()
                    .map(|m| format!("{} ({})", m.name, m.device)),
            );
            Err(format!(
                "no connected computer matches `{wanted}`; available: {}",
                names.join(", ")
            ))
        }
        many => {
            let list: Vec<String> = many
                .iter()
                .map(|m| format!("{} ({})", m.name, m.device))
                .collect();
            Err(format!(
                "`{wanted}` matches several computers; pass the device id: {}",
                list.join(", ")
            ))
        }
    }
}
