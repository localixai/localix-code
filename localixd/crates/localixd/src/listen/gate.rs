//! Who a request to a listener is, from what it presents, never from its address, and what it is
//! answered: the Unix socket is the device `local`; the TCP port takes a program's `Authorization:
//! Bearer <token>` or a browser's `?ticket=` (traded for its token over `POST /ticket`). A page's
//! `Origin` must be the listener's own or one the person allowed; a request with none is a
//! program's. Each refusal has its own status and words, and is what `access.log` says of it.

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ext::machines::MachineId;
use localixd_contracts::ids::{BROWSER_DEVICE, DeviceId};
use localixd_transport::{Head, Response};
use sha2::{Digest as _, Sha256};

use super::tickets::{TICKET_SECONDS, Tickets, ct_eq};
use crate::devices::AccessView;

/// The one path of the wire.
const ACP_PATH: &str = "/acp";

/// The path of a page's own stream to this machine (`docs/link.md`, "The same stream on this
/// machine"): the handshake is its admission, so the gate lets any origin's upgrade through.
const LOCAL_PATH: &str = "/v1/local";

/// Which listener a request came to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Way {
    /// The Unix socket.
    Socket,
    /// The TCP port, by the port it took, and whether only this machine reaches it.
    Tcp {
        /// The port taken.
        port: u16,
        /// It listens on a loopback address: a page's own stream may come in on it.
        loopback: bool,
    },
    /// The loopback port listened on for pages' own streams alone while no TCP port is set
    /// (`[listen] local`): nothing else is served on it.
    Pages,
    /// The network door (`[listen] door`): devices' own streams alone, from any peer.
    Door,
}

/// What the gate decides by: the listener, the origins the person allowed, the credentials as
/// the files say now, and the owner's token by its hash.
pub(super) struct Gate<'a> {
    pub(super) way: Way,
    pub(super) allowed: &'a [String],
    pub(super) view: &'a AccessView,
    pub(super) owner: &'a str,
}

/// What a request is answered.
#[derive(Debug)]
pub(super) enum Decision {
    /// Upgraded, as the device of this grant.
    Upgrade(DeviceGrant),
    /// Upgraded and carried to another machine of the account (the socket's `?machine=`,
    /// `localixd acp --machine`): only the socket's `local` asks so.
    Machine(MachineId),
    /// Upgraded to a stream of the link's kind, whose handshake says which device it is.
    Local,
    /// Answered so.
    Answer(Response),
    /// Turned away: answered so, and said in `access.log`.
    Refused {
        /// The answer.
        response: Response,
        /// Its status.
        status: u16,
        /// Its words.
        reason: &'static str,
    },
}

fn refused(status: u16, reason: &'static str, cors: &[(&str, String)]) -> Decision {
    let mut response = Response::text(status, reason);
    for (name, value) in cors {
        response = response.with(name, value);
    }
    Decision::Refused {
        response,
        status,
        reason,
    }
}

/// SHA-256 in hex: how a token is known.
pub(super) fn token_hash(token: &str) -> String {
    crate::devices::encode_hex(Sha256::digest(token.as_bytes()).as_slice())
}

/// `^Bearer\s+(\S+)$`, its case ignored.
fn bearer(head: &Head) -> Option<&str> {
    let header = head.header("authorization")?;
    let scheme = header.get(..6)?;
    let rest = header.get(6..)?;
    if !scheme.eq_ignore_ascii_case("bearer") || !rest.starts_with(char::is_whitespace) {
        return None;
    }
    let token = rest.trim_start();
    (!token.is_empty() && !token.contains(char::is_whitespace)).then_some(token)
}

fn origin_allowed(origin: Option<&str>, way: Way, allowed: &[String]) -> bool {
    let Some(origin) = origin else {
        return true;
    };
    let own = match way {
        Way::Tcp { port, .. } => ["127.0.0.1", "localhost", "[::1]"]
            .iter()
            .any(|host| origin == format!("http://{host}:{port}")),
        Way::Socket | Way::Pages | Way::Door => false,
    };
    own || allowed.iter().any(|each| each == origin)
}

/// `GET /v1/local`: served on a loopback port and on the network door alone, an upgrade under
/// the relay's subprotocol.
fn local(head: &Head, way: Way) -> Decision {
    if !matches!(
        way,
        Way::Tcp { loopback: true, .. } | Way::Pages | Way::Door
    ) {
        return Decision::Answer(Response::text(404, "not found"));
    }
    let speaks = head
        .header("sec-websocket-protocol")
        .is_some_and(|offered| {
            offered
                .split(',')
                .any(|one| one.trim() == localixd_contracts::relay::PROTOCOL)
        });
    if head.method() == "GET" && head.is_upgrade() && speaks {
        Decision::Local
    } else {
        let said = "a WebSocket upgrade under localix-relay.v2 is needed";
        Decision::Answer(Response::text(426, said))
    }
}

/// Whether deciding `head` on `way` needs the daemon's `AccessView` from disk.
pub(super) fn needs_view(way: Way, head: &Head, allowed: &[String]) -> bool {
    if head.path() == LOCAL_PATH || matches!(way, Way::Pages | Way::Door) {
        return false;
    }
    if !origin_allowed(head.header("origin"), way, allowed) {
        return false;
    }
    head.path() == ACP_PATH
        || (head.path() == "/ticket" && matches!(way, Way::Tcp { .. }) && head.method() == "POST")
}

/// The headers that let an allowed page of another origin call `POST /ticket`.
fn cors(origin: Option<&str>) -> Vec<(&'static str, String)> {
    let Some(origin) = origin else {
        return Vec::new();
    };
    vec![
        ("access-control-allow-origin", origin.to_owned()),
        ("access-control-allow-methods", "POST".to_owned()),
        ("access-control-allow-headers", "authorization".to_owned()),
        ("access-control-max-age", "600".to_owned()),
        ("vary", "origin".to_owned()),
    ]
}

impl Gate<'_> {
    /// The device behind a bearer token (`byToken`).
    fn by_token(&self, head: &Head) -> Result<DeviceGrant, (u16, &'static str)> {
        let token = bearer(head).ok_or((401, "a bearer token is needed"))?;
        let hash = token_hash(token);
        let device = if ct_eq(hash.as_bytes(), self.owner.as_bytes()) {
            DeviceId::local()
        } else {
            let mut matched = None;
            for (stored, device) in &self.view.tokens {
                if ct_eq(hash.as_bytes(), stored.as_bytes()) {
                    matched = Some(device.clone());
                }
            }
            matched.ok_or((401, "unknown token"))?
        };
        self.view
            .admitted(&device)
            .ok_or((403, "this device may not connect"))
    }

    /// The device behind the Unix socket: `local`, or this machine's browser when the address
    /// asks for it (`?device=browser`). Whoever reaches the socket could be `local`, so asking to
    /// be the narrower device is theirs to do; no other device is reached so.
    fn by_socket(&self, head: &Head) -> Result<DeviceGrant, (u16, &'static str)> {
        let device = match head.param("device") {
            None => DeviceId::local(),
            Some(BROWSER_DEVICE) => DeviceId::browser(),
            Some(_) => return Err((403, "the socket is this machine or its browser")),
        };
        self.view
            .admitted(&device)
            .ok_or((403, "this device may not connect"))
    }

    /// The device behind a WebSocket upgrade: a ticket in the address, else a bearer token.
    fn by_upgrade(
        &self,
        head: &Head,
        tickets: &mut Tickets,
        now: u64,
    ) -> Result<DeviceGrant, (u16, &'static str)> {
        let Some(ticket) = head.param("ticket") else {
            return self.by_token(head);
        };
        let device = tickets
            .redeem(ticket, now)
            .ok_or((401, "unknown, used or expired ticket"))?;
        self.view
            .admitted(&device)
            .ok_or((403, "this device may not connect"))
    }

    /// What `head` is answered, at `now` on the listener's clock; `mint` makes a ticket's
    /// random text.
    pub(super) fn decide(
        &self,
        head: &Head,
        tickets: &mut Tickets,
        now: u64,
        mint: &mut dyn FnMut() -> Option<String>,
    ) -> Decision {
        if head.path() == LOCAL_PATH {
            return local(head, self.way);
        }
        if matches!(self.way, Way::Pages | Way::Door) {
            return Decision::Answer(Response::text(404, "not found"));
        }
        let origin = head.header("origin");
        if !origin_allowed(origin, self.way, self.allowed) {
            return refused(403, "this origin may not connect", &[]);
        }
        if head.path() == ACP_PATH && self.way == Way::Socket && head.param("machine").is_some() {
            return self.to_machine(head);
        }
        if head.path() == ACP_PATH {
            let verdict = match self.way {
                Way::Socket => self.by_socket(head),
                Way::Tcp { .. } | Way::Pages | Way::Door => self.by_upgrade(head, tickets, now),
            };
            return match verdict {
                Err((status, reason)) => refused(status, reason, &[]),
                Ok(_) if !head.is_upgrade() => {
                    Decision::Answer(Response::text(426, "a WebSocket upgrade is needed"))
                }
                Ok(grant) => Decision::Upgrade(grant),
            };
        }
        if head.path() == "/ticket" && matches!(self.way, Way::Tcp { .. }) {
            return self.ticket(head, origin, tickets, now, mint);
        }
        Decision::Answer(Response::text(404, "not found"))
    }

    /// `?machine=<device>` on the socket: the local device, carried to that machine.
    fn to_machine(&self, head: &Head) -> Decision {
        let named = head
            .param("machine")
            .map_or_else(String::new, str::to_owned);
        let Ok(device) = MachineId::try_from(named) else {
            return refused(400, "not a device id", &[]);
        };
        if head.param("device").is_some() {
            return refused(403, "the socket is this machine or its browser", &[]);
        }
        if self.view.admitted(&DeviceId::local()).is_none() {
            return refused(403, "this device may not connect", &[]);
        }
        if head.is_upgrade() {
            Decision::Machine(device)
        } else {
            Decision::Answer(Response::text(426, "a WebSocket upgrade is needed"))
        }
    }

    /// `POST /ticket`: the bearer's device, traded for a ticket.
    fn ticket(
        &self,
        head: &Head,
        origin: Option<&str>,
        tickets: &mut Tickets,
        now: u64,
        mint: &mut dyn FnMut() -> Option<String>,
    ) -> Decision {
        let cors = cors(origin);
        let with_cors = |mut response: Response| {
            for (name, value) in &cors {
                response = response.with(name, value);
            }
            response
        };
        if head.method() == "OPTIONS" {
            return Decision::Answer(with_cors(Response::empty(204)));
        }
        if head.method() != "POST" {
            return Decision::Answer(Response::text(405, "POST only").with("allow", "POST"));
        }
        let grant = match self.by_token(head) {
            Ok(grant) => grant,
            Err((status, reason)) => return refused(status, reason, &cors),
        };
        let Some(ticket) = mint() else {
            return Decision::Answer(Response::text(500, "no randomness for a ticket"));
        };
        let body = serde_json::json!({ "ticket": ticket, "expires_in": TICKET_SECONDS });
        tickets.issue(ticket, grant.device, now);
        let response = Response::json(200, body.to_string()).with("cache-control", "no-store");
        Decision::Answer(with_cors(response))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_origin_is_the_listeners_own_or_one_allowed() {
        assert!(origin_allowed(None, Way::Socket, &[]));
        assert!(!origin_allowed(
            Some("http://127.0.0.1:1"),
            Way::Socket,
            &[]
        ));
        assert!(origin_allowed(
            Some("http://localhost:7787"),
            Way::Tcp {
                port: 7787,
                loopback: true
            },
            &[]
        ));
        let allowed = ["http://localhost:5173".to_owned()];
        assert!(origin_allowed(
            Some("http://localhost:5173"),
            Way::Tcp {
                port: 1,
                loopback: true
            },
            &allowed
        ));
        assert!(!origin_allowed(
            Some("https://evil.example"),
            Way::Tcp {
                port: 1,
                loopback: true
            },
            &allowed
        ));
    }
}
