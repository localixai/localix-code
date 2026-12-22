//! Guests' sockets (docs/RELAY.md, "Guests"): a device outside the account holds no token, so
//! `/v1/pair/<nameplate>` and `/v1/reach/<device>` take the subprotocol alone, no token, ticket
//! or proof. A nameplate is routed to the machine whose link holds it now, and taken: a code pairs
//! once; none held is `4404 no_pairing`. A device id is routed to that machine while it holds its
//! link, else `4404 offline`. The stream is then a client's stream as any (`stream.rs`), counted
//! under the guest's address ([`Peer`]) on that machine; the machine's own handshake decides
//! whether the guest gets anything through it. What a machine says of its invites on its link is kept here too.

use crate::held::HeldWs;
use crate::metrics::Endpoint;
use crate::relay::{Relay, Who};
use crate::socket::Step;
use crate::stream::{Client, refuse, route};
use crate::trail;
use crate::upgrade::{accept_guest, switch};
use axum::body::Body;
use axum::http::{Request, Response};
use relay_domain::{ClientWord, Close, DeviceId, Nameplate, Sub};
use relay_wire::Pairing;
use std::net::{IpAddr, Ipv6Addr};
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
    let tcp_peer = req
        .extensions()
        .get::<Peer>()
        .map_or(IpAddr::V6(Ipv6Addr::UNSPECIFIED), |p| p.0);
    let effective = relay.trusted_proxies.client_of(tcp_peer, req.headers());
    let address = octets(effective);
    let accepted = match accept_guest(relay, &mut req) {
        Ok(accepted) => accepted,
        Err(turned) => return turned.answer(),
    };
    let task = Arc::clone(relay);
    switch(relay, accepted, move |ws, ()| {
        serve(task, ws, asked, address)
    })
}

/// The guest's address as sixteen bytes, an IPv4 one mapped into IPv6.
const fn octets(ip: IpAddr) -> [u8; 16] {
    match ip {
        IpAddr::V4(v4) => v4.to_ipv6_mapped().octets(),
        IpAddr::V6(v6) => v6.octets(),
    }
}

async fn serve(relay: Arc<Relay>, mut ws: HeldWs, asked: Asked, address: [u8; 16]) {
    let endpoint = match asked {
        Asked::Pair(_) => Endpoint::Pair,
        Asked::Reach(_) => Endpoint::Reach,
    };
    ws.mark_open(Arc::clone(&relay), endpoint);
    match machine_of(&relay, asked) {
        Ok((machine, account)) => {
            trail::guest(endpoint.label());
            let client = Client {
                account,
                device: guest_at(&relay, &machine, address),
                exp: None,
                word: ClientWord::Guest,
                endpoint,
            };
            route(Arc::clone(&relay), ws, client, machine).await;
        }
        Err(why) => refuse(&relay, ws, (endpoint, None), why).await,
    }
}

/// The key a guest of `address` counts under on `machine`: one of its own for each machine, so
/// what guests do on one machine never uses up their places on another, also where many people
/// come from one address (a carrier's, a proxy's).
fn guest_at(relay: &Relay, machine: &DeviceId, address: [u8; 16]) -> DeviceId {
    let both = [machine.id_bytes(), address].concat();
    DeviceId::of_key_digest(&relay.gate.sha256(&both))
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
