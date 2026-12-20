//! Streams (docs/RELAY.md, "Streams"). A client's `/v1/connect/<device>` asks presence for the
//! machine: its spare takes the client's socket at once; or else the machine is sent `open` on its
//! link and the client waits, up to the pairing limit, for the machine to dial
//! `/v1/stream/<id>`. A machine away, another account's, one that does not dial in time, and a
//! dial of an id the device does not hold are all `4404`; a device at its most streams is `4429`.
//! Either end outside its account's trust log is `4403` (docs/RELAY.md, "Admission by the log"),
//! unless the machine admits by the account: then every client of its account reaches it
//! ("Admission by the account").

use crate::held::HeldWs;
use crate::pump::{End, pump};
use crate::relay::{Joining, LinkCmd, Relay, Who};
use crate::{trail, trust};
use relay_domain::{Close, DeviceId, Refused, Route, Sub};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::oneshot;
use tokio::time::timeout;

/// How many times a client tries a spare that ended as it was taken before it is offline.
const TRIES: usize = 2;

/// A machine dialled the stream `id`. Only a machine its clients may reach is sent `open`; the log
/// is read again for one removed since, unless the machine admits by the account.
pub(crate) async fn dialled(relay: Arc<Relay>, ws: HeldWs, who: Who, id: relay_domain::StreamId) {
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

/// Who asks for a stream: a device of the account, or a guest counted under the key of its
/// address (docs/RELAY.md, "Guests").
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Asker {
    /// A device the account's log holds, admitted by its token or a page's ticket.
    Device,
    /// A guest: no token, the machine's handshake its whole admission.
    Guest,
}

/// A client of a stream: its account (a guest's is the machine's), its key, the `exp` of what
/// admitted it (`None` for a guest), and what it is.
pub(crate) struct Client {
    pub(crate) account: Sub,
    pub(crate) device: DeviceId,
    pub(crate) exp: Option<u64>,
    pub(crate) asker: Asker,
}

/// A client asks for a stream to `machine`.
pub(crate) async fn connect(relay: Arc<Relay>, ws: HeldWs, who: Who, machine: DeviceId) {
    let client = &who.proven.device;
    let account = &who.proven.account;
    if let Err(why) = trust::reaches(&relay, account, &machine, Some(client)).await {
        return refuse(&relay, ws, client, why).await;
    }
    let client = Client {
        account: who.proven.account,
        device: who.proven.device,
        exp: Some(who.admitted.exp),
        asker: Asker::Device,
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
            Tried::Refused(back, why) => return refuse(&relay, back, &client.device, why).await,
        };
    }
    refuse(&relay, ws, &client.device, Close::Offline).await;
}

/// One try: the spare, or `open` on the link and the wait for the machine's dial.
async fn attempt(relay: &Arc<Relay>, mut ws: HeldWs, client: &Client, machine: &DeviceId) -> Tried {
    let me = &client.device;
    let id = relay.presence.stream_id();
    let (tx, rx) = oneshot::channel();
    let routed = match client.asker {
        Asker::Device => {
            let pair = (machine, me);
            relay
                .presence
                .connect(&client.account, pair, id.clone(), tx)
        }
        Asker::Guest => relay.presence.connect_guest((machine, me), id.clone(), tx),
    };
    let (link, word) = match routed {
        Err(Refused::Offline) => return Tried::Refused(ws, Close::Offline),
        Err(Refused::Limited) => return Tried::Refused(ws, Close::Limited),
        Ok((Route::Spare(spare), word)) => {
            let joining = Joining {
                socket: ws,
                client: me.clone(),
                exp: client.exp,
                word,
            };
            return match spare.send(joining) {
                Ok(()) => Tried::Done,
                Err(back) => {
                    relay.presence.release(machine, me);
                    Tried::Again(back.socket)
                }
            };
        }
        Ok((Route::Open(link), word)) => (link, word),
    };
    // A full queue leaves the machine unasked; the wait then ends `4404`.
    let _asked = link.try_send(LinkCmd::Open(id.clone()));
    drop(link);
    let pairing = Duration::from_millis(relay.settings.pairing.millis());
    let paired = tokio::select! {
        res = timeout(pairing, rx) => res,
        () = ws.wait_grant_revoked() => {
            relay.presence.abandon(machine, &id);
            relay.presence.release(machine, me);
            return Tried::Refused(ws, Close::Token);
        }
    };
    if let Ok(Ok((socket, machine_exp))) = paired {
        let ends = (
            End {
                socket: ws,
                device: me.clone(),
                exp: client.exp,
            },
            End {
                socket,
                device: machine.clone(),
                exp: Some(machine_exp),
            },
        );
        pump(Arc::clone(relay), (&client.account, word), ends.0, ends.1).await;
        return Tried::Done;
    }
    relay.presence.abandon(machine, &id);
    relay.presence.release(machine, me);
    Tried::Refused(ws, Close::Offline)
}

/// Closes a client's socket that got no stream.
pub(crate) async fn refuse(relay: &Relay, ws: HeldWs, client: &DeviceId, why: Close) {
    relay.metrics.refused(why.reason());
    trail::no_stream(client, why);
    ws.close(why).await;
}
