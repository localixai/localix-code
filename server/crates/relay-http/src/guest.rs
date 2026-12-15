//! Guests' sockets (docs/RELAY.md, "Guests"): a device outside the account holds no token, so
//! `/v1/pair/<nameplate>` and `/v1/reach/<device>` take the subprotocol alone, no token, ticket
//! or proof. A nameplate is routed to the machine whose link holds it now, and taken: a code pairs
//! once; none held is `4404 no_pairing`. A device id is routed to that machine while it holds its
//! link, else `4404 offline`. The stream is then a client's stream as any (`stream.rs`), counted
//! under the guest's address ([`Peer`]); the machine's own handshake decides whether the guest
//! gets anything through it. What a machine says of its invites on its link is kept here too.

use crate::metrics::ENDPOINTS;
use crate::relay::{Relay, Who};
use crate::socket::{Step, Ws};
use crate::stream::{Asker, Client, refuse, route};
use crate::trail;
use crate::upgrade::{accept_guest, switch};
use axum::body::Body;
use axum::http::{Request, Response};
use relay_domain::{Close, DeviceId, Nameplate, Sub, guest_key};
use relay_wire::Pairing;
use std::net::IpAddr;
use std::sync::Arc;

/// The address a connection came from, put on each of its requests by the server: what a guest's
/// streams count under. A request without one counts under the unspecified address.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Peer(pub IpAddr);

/// Where a guest asked to go.
pub(crate) enum Asked {
    /// The machine holding an invite under this nameplate.
    Pair(Nameplate),
    /// This machine.
    Reach(DeviceId),
}

/// A guest's WebSocket, routed as `asked`.
pub(crate) fn socket(relay: &Arc<Relay>, mut req: Request<Body>, asked: Asked) -> Response<Body> {
    let guest = guest_key(octets(req.extensions().get::<Peer>()));
    let accepted = match accept_guest(relay, &mut req) {
        Ok(accepted) => accepted,
        Err(turned) => return turned.answer(),
    };
    let task = Arc::clone(relay);
    switch(relay, accepted, move |ws, ()| serve(task, ws, asked, guest))
}

/// The guest's address as sixteen bytes, an IPv4 one mapped into IPv6.
fn octets(peer: Option<&Peer>) -> [u8; 16] {
    match peer.map(|p| p.0) {
        Some(IpAddr::V4(v4)) => v4.to_ipv6_mapped().octets(),
        Some(IpAddr::V6(v6)) => v6.octets(),
        None => [0; 16],
    }
}

async fn serve(relay: Arc<Relay>, ws: Ws, asked: Asked, guest: DeviceId) {
    let endpoint = match asked {
        Asked::Pair(_) => 5,
        Asked::Reach(_) => 6,
    };
    relay.metrics.connected(endpoint);
    let name = ENDPOINTS.get(endpoint).copied().unwrap_or("?");
    match machine_of(&relay, asked) {
        Ok((machine, account)) => {
            trail::guest(name);
            let client = Client {
                account,
                device: guest,
                exp: u64::MAX,
                asker: Asker::Guest,
            };
            route(Arc::clone(&relay), ws, client, machine).await;
        }
        Err(why) => refuse(&relay, ws, &guest, why).await,
    }
    relay.metrics.disconnected();
}

/// The machine a guest goes to, and its account, or why none.
fn machine_of(relay: &Relay, asked: Asked) -> Result<(DeviceId, Sub), Close> {
    match asked {
        Asked::Pair(nameplate) => relay
            .presence
            .take_nameplate(&nameplate)
            .ok_or(Close::NoPairing),
        Asked::Reach(machine) => match relay.presence.account_of(&machine) {
            Some(account) => Ok((machine, account)),
            None => Err(Close::Offline),
        },
    }
}

/// What a machine said of its invites on its link: kept, or withdrawn. Nothing is answered.
pub(crate) fn on_pairing(relay: &Relay, who: &Who, pairing: Pairing) -> Step {
    let device = &who.proven.device;
    match pairing {
        Pairing::Hold(nameplate, span) => {
            // A machine past its bound of invites holds no more; its guests find no pairing.
            let _held = relay.presence.hold(device, nameplate, span);
        }
        Pairing::Withdraw(nameplate) => relay.presence.withdraw(device, &nameplate),
    }
    Step::Nothing
}
