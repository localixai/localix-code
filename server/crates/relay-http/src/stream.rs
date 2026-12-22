//! Streams (docs/RELAY.md, "Streams"). A client's `/v1/connect/<device>` asks presence for the
//! machine: its spare takes the client's socket at once; or else the machine is sent `open` on its
//! link and the client waits, up to the pairing limit, for the machine to dial
//! `/v1/stream/<id>`. A machine away, another account's, one that does not dial in time, and a
//! dial of an id the device does not hold are all `4404`; a device at its most streams is `4429`.
//! Either end outside its account's trust log is `4403` (docs/RELAY.md, "Admission by the log"),
//! unless the machine admits by the account: then every client of its account reaches it
//! ("Admission by the account"). An MCP resource's token opens a stream from the device of a
//! configured MCP server alone ("MCP servers"); any other is `4403`.

use crate::held::HeldWs;
use crate::metrics::Endpoint;
use crate::pump::{End, pump};
use crate::relay::{Joining, LinkCmd, Relay, Who};
use crate::{trail, trust};
use relay_domain::{ClientWord, Close, DeviceId, Party, Route, StreamId, Sub};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::oneshot;
use tokio::time::timeout;

/// How many times a client tries a spare that ended as it was taken before it is offline.
const TRIES: usize = 2;

/// A machine dialled the stream `id`. Only a machine its clients may reach is sent `open`; the log
/// is read again for one removed since, unless the machine admits by the account.
pub(crate) async fn dialled(relay: Arc<Relay>, ws: HeldWs, who: Who, id: StreamId) {
    let proven = &who.proven;
    if let Err(why) = trust::holds(&relay, &proven.account, &proven.device).await {
        drop(relay.presence.claim(&proven.device, &id));
        relay.metrics.refused(why.reason());
        trail::socket_refused("stream", &proven.device, why);
        return ws.close(why).await;
    }
    let Some(deliver) = relay.presence.claim(&proven.device, &id) else {
        relay.metrics.refused("offline");
        return ws.close(Close::Offline).await;
    };
    if let Err((ws, _exp)) = deliver.send((ws, who.admitted.exp)) {
        ws.close(Close::Offline).await;
    }
}

/// How one try of a client's stream went.
enum Tried {
    /// The stream ran and ended, or the spare took the socket.
    Done,
    /// The spare ended as it was taken: try again with the socket.
    Again(HeldWs),
    /// Refused, with the socket to close.
    Refused(HeldWs, Close),
}

/// A client of a stream: its account (a guest's is the machine's), its key (a guest's, of its
/// address: docs/RELAY.md, "Guests"), the `exp` of what admitted it (`None` for a guest), what the
/// machine is told it is, and the endpoint it came by.
pub(crate) struct Client {
    pub(crate) account: Sub,
    pub(crate) device: DeviceId,
    pub(crate) exp: Option<u64>,
    pub(crate) word: ClientWord,
    pub(crate) endpoint: Endpoint,
}

impl Client {
    /// What the log names it by: its endpoint and its device, a guest's by the endpoint alone.
    fn named(&self) -> (Endpoint, Option<&DeviceId>) {
        let device = (self.word == ClientWord::Member).then_some(&self.device);
        (self.endpoint, device)
    }
}

/// A client asks for a stream to `machine`.
pub(crate) async fn connect(relay: Arc<Relay>, ws: HeldWs, who: Who, machine: DeviceId) {
    let client = &who.proven.device;
    let account = &who.proven.account;
    let named = (Endpoint::Connect, Some(client));
    if !relay.gate.opens_streams(&who.admitted, client) {
        return refuse(&relay, ws, named, Close::Untrusted).await;
    }
    if let Err(why) = trust::reaches(&relay, account, &machine, Some(client)).await {
        return refuse(&relay, ws, named, why).await;
    }
    let client = Client {
        account: who.proven.account,
        device: who.proven.device,
        exp: Some(who.admitted.exp),
        word: ClientWord::Member,
        endpoint: Endpoint::Connect,
    };
    route(relay, ws, client, machine).await;
}

/// The stream of `client` to `machine`: its spare, or `open` on its link and the machine's dial,
/// tried again once when a spare ended as it was taken.
pub(crate) async fn route(relay: Arc<Relay>, ws: HeldWs, client: Client, machine: DeviceId) {
    let mut ws = ws;
    for _ in 0..TRIES {
        ws = match attempt(&relay, ws, &client, &machine).await {
            Tried::Done => return,
            Tried::Again(back) => back,
            Tried::Refused(back, why) => return refuse(&relay, back, client.named(), why).await,
        };
    }
    refuse(&relay, ws, client.named(), Close::Offline).await;
}

/// One try: the spare, or `open` on the link and the wait for the machine's dial.
async fn attempt(relay: &Arc<Relay>, ws: HeldWs, client: &Client, machine: &DeviceId) -> Tried {
    let me = &client.device;
    let id = relay.presence.stream_id();
    let (tx, rx) = oneshot::channel();
    let routed = match client.word {
        ClientWord::Member => {
            let pair = (machine, me);
            relay
                .presence
                .connect(&client.account, pair, id.clone(), tx)
        }
        ClientWord::Guest => relay.presence.connect_guest((machine, me), id.clone(), tx),
    };
    let route = match routed {
        Ok(route) => route,
        Err(refused) => return Tried::Refused(ws, refused.into()),
    };
    match route {
        Route::Spare(spare) => {
            let joining = Joining {
                socket: ws,
                account: client.account.clone(),
                client: me.clone(),
                exp: client.exp,
                word: client.word,
            };
            match spare.send(joining) {
                Ok(()) => Tried::Done,
                Err(back) => {
                    release(relay, client, machine);
                    Tried::Again(back.socket)
                }
            }
        }
        Route::Open(link) => {
            // A full queue leaves the machine unasked; the wait then ends `4404`.
            let _asked = link.try_send(LinkCmd::Open(id.clone()));
            drop(link);
            by_dial(relay, ws, client, machine, (id, rx)).await
        }
    }
}

/// The wait for the machine to dial the stream `id` it was asked for, and the stream it brings.
async fn by_dial(
    relay: &Arc<Relay>,
    mut ws: HeldWs,
    client: &Client,
    machine: &DeviceId,
    (id, rx): (StreamId, oneshot::Receiver<(HeldWs, u64)>),
) -> Tried {
    let pairing = Duration::from_millis(relay.settings.pairing.millis());
    let paired = tokio::select! {
        res = timeout(pairing, rx) => res.ok().and_then(Result::ok).ok_or(Close::Offline),
        () = ws.wait_grant_revoked() => Err(Close::Token),
    };
    let (socket, machine_exp) = match paired {
        Ok(dialled) => dialled,
        Err(why) => {
            relay.presence.abandon(machine, &id);
            release(relay, client, machine);
            return Tried::Refused(ws, why);
        }
    };
    let ends = (
        End {
            socket: ws,
            device: client.device.clone(),
            exp: client.exp,
        },
        End {
            socket,
            device: machine.clone(),
            exp: Some(machine_exp),
        },
    );
    pump(
        Arc::clone(relay),
        (&client.account, client.word),
        ends.0,
        ends.1,
    )
    .await;
    Tried::Done
}

/// Gives back what a stream that never ran was counted on.
fn release(relay: &Relay, client: &Client, machine: &DeviceId) {
    let served = Party::Member(client.account.clone(), machine.clone());
    let asked = Party::client(&client.account, &client.device, client.word);
    relay.presence.release(&served, &asked);
}

/// Closes the socket of a client that got no stream, named in the log by its endpoint and device.
pub(crate) async fn refuse(
    relay: &Relay,
    ws: HeldWs,
    (endpoint, device): (Endpoint, Option<&DeviceId>),
    why: Close,
) {
    relay.metrics.refused(why.reason());
    trail::no_stream(endpoint.label(), device, why);
    ws.close(why).await;
}
