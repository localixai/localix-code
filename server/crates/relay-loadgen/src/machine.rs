//! A machine and its clients as the rig plays them (docs/RELAY.md, "The link", "Streams"): a link
//! dialled, proven and placed by its hello (admission by the account, so no trust log is needed),
//! each `open` answered by dialling the stream and echoing every binary frame; and a client's
//! stream to a machine of its account.

use crate::device::{Device, token_digest};
use crate::issuer::{Issuer, MACHINE};
use crate::socket::{Dial, Failed, Ws, next_text, open, prove};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use futures_util::{SinkExt as _, StreamExt as _};
use serde_json::{Value, json};
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::sync::watch;
use tokio_tungstenite::tungstenite::Message;

/// The most machines one account holds (the relay's `machines_per_account` default).
pub(crate) const PER_ACCOUNT: usize = 16;

/// The server as the rig's devices reach it.
pub(crate) struct Rig {
    pub(crate) at: SocketAddr,
    /// The relay's address.
    pub(crate) relay: String,
    /// The origin pages are served from.
    pub(crate) origin: String,
}

/// An account: its machines' token and that token's digest.
pub(crate) struct Account {
    pub(crate) sub: String,
    pub(crate) token: String,
    pub(crate) digest: [u8; 32],
}

impl Account {
    /// The account `n`, a machine's token minted by `issuer` for `relay`.
    pub(crate) fn new(issuer: &Issuer, relay: &str, n: usize, now: u64) -> Self {
        let sub = format!("rig-{n}");
        let token = issuer.token((relay, MACHINE), &sub, now);
        let digest = token_digest(&token);
        Self { sub, token, digest }
    }
}

/// A machine of an account, and the client device that reaches it.
pub(crate) struct Machine {
    pub(crate) device: Device,
    pub(crate) client: Device,
    pub(crate) account: Arc<Account>,
}

/// `n` machines, `PER_ACCOUNT` to an account.
pub(crate) fn machines(issuer: &Issuer, relay: &str, n: usize, now: u64) -> Vec<Arc<Machine>> {
    let accounts: Vec<Arc<Account>> = (0..n.div_ceil(PER_ACCOUNT))
        .map(|a| Arc::new(Account::new(issuer, relay, a, now)))
        .collect();
    (0..n)
        .filter_map(|i| {
            let account = Arc::clone(accounts.get(i / PER_ACCOUNT)?);
            Some(Arc::new(Machine {
                device: Device::of(&format!("machine-{i}")),
                client: Device::of(&format!("client-{i}")),
                account,
            }))
        })
        .collect()
}

/// Opens `machine`'s link and sends its hello; resolves once the relay placed it (the log's tip
/// comes right after the hello).
pub(crate) async fn link(rig: &Rig, machine: &Machine) -> Result<Ws, Failed> {
    let dial = Dial {
        at: rig.at,
        path: "/relay/v1/link",
        bearer: Some(&machine.account.token),
        origin: None,
    };
    let mut ws = open(&dial).await?;
    prove(
        &mut ws,
        &machine.device,
        &rig.relay,
        &machine.account.digest,
    )
    .await?;
    let hello = json!({"hello": {
        "name": "rig", "hostname": "rig", "version": "0", "admission": "account",
        "noise": URL_SAFE_NO_PAD.encode(machine.device.public()),
    }});
    ws.send(Message::text(hello.to_string())).await?;
    loop {
        if next_text(&mut ws).await?.get("log").is_some() {
            return Ok(ws);
        }
    }
}

/// Serves `machine`'s link until it ends or `stop` changes: each `open` dialled and echoed.
pub(crate) async fn serve(
    rig: Arc<Rig>,
    machine: Arc<Machine>,
    mut ws: Ws,
    mut stop: watch::Receiver<u64>,
) {
    loop {
        let heard = tokio::select! {
            _ = stop.changed() => return cut(&ws),
            heard = next_text(&mut ws) => heard,
        };
        let Ok(frame) = heard else { return };
        if let Some(id) = frame.get("open").and_then(Value::as_str) {
            let (rig, machine, id) = (Arc::clone(&rig), Arc::clone(&machine), id.to_owned());
            tokio::spawn(async move { echo(&rig, &machine, &id).await });
        }
    }
}

/// Drops the link as a network that went away would: a reset, no closing handshake, and no
/// connection left waiting out its time on the rig's side.
fn cut(ws: &Ws) {
    let _linger = ws.get_ref().set_zero_linger();
}

/// The machine's end of stream `id`: every binary frame sent back as it came.
async fn echo(rig: &Rig, machine: &Machine, id: &str) -> Result<(), Failed> {
    let path = format!("/relay/v1/stream/{id}");
    let dial = Dial {
        at: rig.at,
        path: &path,
        bearer: Some(&machine.account.token),
        origin: None,
    };
    let mut ws = open(&dial).await?;
    prove(
        &mut ws,
        &machine.device,
        &rig.relay,
        &machine.account.digest,
    )
    .await?;
    while let Some(message) = ws.next().await {
        match message? {
            Message::Binary(bytes) => ws.send(Message::Binary(bytes)).await?,
            Message::Close(_) => break,
            Message::Text(_) | Message::Ping(_) | Message::Pong(_) | Message::Frame(_) => {}
        }
    }
    Ok(())
}

/// A client's stream to `machine`, proven as its client device.
pub(crate) async fn connect(rig: &Rig, machine: &Machine) -> Result<Ws, Failed> {
    let path = format!("/relay/v1/connect/{}", machine.device.id);
    let dial = Dial {
        at: rig.at,
        path: &path,
        bearer: Some(&machine.account.token),
        origin: None,
    };
    let mut ws = open(&dial).await?;
    prove(
        &mut ws,
        &machine.client,
        &rig.relay,
        &machine.account.digest,
    )
    .await?;
    Ok(ws)
}
