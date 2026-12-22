//! The client connections the core knows: each with the device its credential named and that
//! device's grant, as the transport handed it over, and where it stands with `initialize`: not
//! yet, in plain ACP, or with the `_ai.localix/*` extension it advertised. What a grant allows is
//! access's; when a peer is in, which sessions it watches, is the sessions'.

use std::collections::BTreeMap;

use localixd_contracts::access::{Capability, Decision};

use crate::{ConnId, DeviceGrant};

/// What a client's `initialize` said of the extension (`ai.localix/protocol` under its
/// capabilities `_meta`, `localixd_contracts::meta::advertised`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Speaks {
    /// It did not advertise the extension: it is sent plain ACP alone.
    Plain,
    /// It advertised the extension: it is sent our notifications and requests too.
    Extension,
}

/// The questions a client's `initialize` said it can put to a person beyond permissions
/// (`capabilities.elicitation`): a harness's form or link reaches only a client that takes it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Takes {
    /// It renders forms (`elicitation.form`).
    pub form: bool,
    /// It opens links (`elicitation.url`).
    pub url: bool,
}

/// Where a connection stands with `initialize`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Hello {
    /// It has not said `initialize` yet.
    Waiting,
    /// It said `initialize`, and what it advertised.
    Said(Speaks),
}

/// One client connection.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Peer {
    grant: DeviceGrant,
    hello: Hello,
    protocol: u32,
    takes: Takes,
    follows: bool,
}

impl Peer {
    /// What its device may do.
    #[must_use]
    pub const fn grant(&self) -> &DeviceGrant {
        &self.grant
    }

    /// Whether its device may do `capability` now, unasked, wherever it is for (a folder or a
    /// harness is `access::allows`'s to bound).
    #[must_use]
    pub fn may(&self, capability: Capability) -> bool {
        self.grant.decisions.of(capability) == Decision::Allow
    }

    /// Whether it has said `initialize`.
    #[must_use]
    pub const fn initialized(&self) -> bool {
        matches!(self.hello, Hello::Said(_))
    }

    /// Whether it said `initialize` advertising the extension, so the daemon may send it
    /// `_ai.localix/*` notifications and requests.
    #[must_use]
    pub const fn speaks_extension(&self) -> bool {
        matches!(self.hello, Hello::Said(Speaks::Extension))
    }

    /// Whether it follows the terminals (`_ai.localix/terminals/follow`): it hears what each
    /// one it may reach says beyond its screen, attached or not.
    #[must_use]
    pub const fn follows_terminals(&self) -> bool {
        self.follows
    }

    /// The protocol of the extension it is spoken to in (`meta::spoken`): ours until its
    /// `initialize` says an older one the daemon still serves.
    #[must_use]
    pub const fn protocol(&self) -> u32 {
        self.protocol
    }

    /// The questions beyond permissions its `initialize` said it takes.
    #[must_use]
    pub const fn takes(&self) -> Takes {
        self.takes
    }
}

/// Every open client connection, by its number.
#[derive(Debug, Default)]
pub struct Peers {
    open: BTreeMap<ConnId, Peer>,
}

impl Peers {
    /// One connection, if it is open.
    #[must_use]
    pub fn get(&self, conn: ConnId) -> Option<&Peer> {
        self.open.get(&conn)
    }

    /// Every open connection, in the order they opened.
    pub fn iter(&self) -> impl Iterator<Item = (ConnId, &Peer)> {
        self.open.iter().map(|(conn, peer)| (*conn, peer))
    }

    /// The connections of the clients `wanted` picks, in the order they opened: whom a family
    /// tells what changed (`World::tell`).
    pub fn matching(&self, wanted: impl Fn(&Peer) -> bool) -> Vec<ConnId> {
        self.iter()
            .filter(|(_, peer)| wanted(peer))
            .map(|(conn, _)| conn)
            .collect()
    }

    /// How many are open.
    #[must_use]
    pub fn len(&self) -> usize {
        self.open.len()
    }

    /// Whether none is.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.open.is_empty()
    }

    pub(crate) fn open(&mut self, conn: ConnId, grant: DeviceGrant) {
        self.open.insert(
            conn,
            Peer {
                grant,
                hello: Hello::Waiting,
                protocol: localixd_contracts::meta::LOCALIX_PROTOCOL,
                takes: Takes::default(),
                follows: false,
            },
        );
    }

    pub(crate) fn initialized(&mut self, conn: ConnId, speaks: Speaks) {
        if let Some(peer) = self.open.get_mut(&conn) {
            peer.hello = Hello::Said(speaks);
        }
    }

    /// Keeps the protocol a connection is spoken to in (`meta::spoken`).
    pub(crate) fn speaking(&mut self, conn: ConnId, protocol: u32) {
        if let Some(peer) = self.open.get_mut(&conn) {
            peer.protocol = protocol;
        }
    }

    /// Keeps what a connection's `initialize` said it takes.
    pub(crate) fn taking(&mut self, conn: ConnId, takes: Takes) {
        if let Some(peer) = self.open.get_mut(&conn) {
            peer.takes = takes;
        }
    }

    /// Whether a connection follows the terminals from now on.
    pub(crate) fn follow_terminals(&mut self, conn: ConnId, on: bool) {
        if let Some(peer) = self.open.get_mut(&conn) {
            peer.follows = on;
        }
    }

    /// Replaces a connection's grant (`World::regrant`).
    pub(crate) fn regrant(&mut self, conn: ConnId, grant: DeviceGrant) {
        if let Some(peer) = self.open.get_mut(&conn) {
            peer.grant = grant;
        }
    }

    pub(crate) fn close(&mut self, conn: ConnId) -> bool {
        self.open.remove(&conn).is_some()
    }
}
