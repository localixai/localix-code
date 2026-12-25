//! What the core says to its clients, in the one place each kind of it passes: an answer, a
//! notification to one client or to many, a question, a grant changed. What goes to a client is
//! written here once ([`Json`]), whoever it goes to.

use localixd_contracts::access::{AccessChanged, DeviceGrant};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::notifications::{AccessChangedNote, Notify};
use localixd_contracts::frame::{AskId, ReqId, ToClient};
use localixd_contracts::ids::DeviceId;
use localixd_contracts::json::Json;
use localixd_contracts::meta::METHOD_PREFIX;
use serde::Serialize;
use serde_json::Value;

use super::{Dest, World};
use crate::ConnId;
use crate::effect::{Effect, Level, Log};
use crate::machine::Waiting;
use crate::peers::Peer;

impl World {
    /// Answers a client's request; nothing is sent to a connection closed meanwhile (a harness
    /// that answers after its client left).
    pub fn answer(&mut self, conn: ConnId, req: ReqId, result: Result<Value, Error>) {
        if self.peers.get(conn).is_some() {
            self.out
                .push(Effect::Client(conn, ToClient::answer(req, result)));
        }
    }

    /// Answers a client's request with what is written already.
    pub fn answer_written(&mut self, conn: ConnId, req: ReqId, result: Result<Json, Error>) {
        if self.peers.get(conn).is_some() {
            self.out
                .push(Effect::Client(conn, ToClient::Answer { req, result }));
        }
    }

    /// Answers a client's request with `value`, or with `-32603` and a log line when it does not
    /// serialize (a bug of ours, never the client's).
    pub fn answer_with(&mut self, conn: ConnId, req: ReqId, value: &impl Serialize) {
        let result = self.written(value);
        self.answer_written(conn, req, result);
    }

    /// `value` as the text it is sent as, or the internal error (logged) when it does not
    /// serialize.
    pub(crate) fn written(&mut self, value: &impl Serialize) -> Result<Json, Error> {
        Json::of(value).map_err(|error| self.unserializable(&error))
    }

    /// `value` as JSON, or the internal error (logged) when it does not serialize.
    pub(crate) fn serialized(&mut self, value: &impl Serialize) -> Result<Value, Error> {
        serde_json::to_value(value).map_err(|error| self.unserializable(&error))
    }

    /// A value of ours JSON has no form for: logged, and the internal error it is answered with.
    fn unserializable(&mut self, error: &serde_json::Error) -> Error {
        self.log(Log::new(Level::Warn, "core.unserializable").with("error", error));
        Error::internal_error()
    }

    /// What the device of an open connection may do now, its own to hold while the world changes.
    pub(crate) fn grant_of(&self, conn: ConnId) -> Option<DeviceGrant> {
        self.peers.get(conn).map(|peer| peer.grant().clone())
    }

    /// Whether `conn` is a client on this machine: the socket's or the embedded bridge's `local`.
    /// What only it may ask is this machine's own: its remote access, an address of its loopback.
    pub(crate) fn at_this_machine(&self, conn: ConnId) -> bool {
        (self.peers.get(conn)).is_some_and(|peer| peer.grant().device == DeviceId::local())
    }

    /// Sends a client a notification, if its connection is open and may hear it: one of the
    /// extension's (`_ai.localix/*`) only when the client advertised the extension at
    /// `initialize` ([`Peer::speaks_extension`]). ACP: "Implementations MUST NOT infer peer
    /// support from their own schema selection, generated types, or local feature flags"
    /// (<https://agentclientprotocol.com/protocol/v2/draft/extensibility>), so a plain client is
    /// sent plain ACP alone. Every notification of every family passes here or through
    /// [`World::tell`], which asks the same, so the rule holds in one place.
    pub fn notify(&mut self, conn: ConnId, method: &'static str, params: impl Into<Json>) {
        if self.hears(conn, method) {
            let params = params.into();
            self.out
                .push(Effect::Client(conn, ToClient::Notify { method, params }));
        }
    }

    /// Tells several clients one thing: `value` is written once, and each that hears it (as
    /// [`World::notify`] decides) is sent the same text.
    pub fn tell(
        &mut self,
        to: impl IntoIterator<Item = ConnId>,
        method: &'static str,
        value: &impl Serialize,
    ) {
        let hearing: Vec<ConnId> = to
            .into_iter()
            .filter(|conn| self.hears(*conn, method))
            .collect();
        if hearing.is_empty() {
            return;
        }
        if let Ok(params) = self.written(value) {
            for conn in hearing {
                self.notify(conn, method, params.clone());
            }
        }
    }

    fn hears(&self, conn: ConnId, method: &str) -> bool {
        self.peers.get(conn).is_some_and(|peer| hears(peer, method))
    }

    /// Asks a client; its answer reaches the family `waiting` names. A family asks a client one
    /// of the extension's requests only when [`Peer::speaks_extension`] (the access desk does).
    pub fn ask_client(
        &mut self,
        conn: ConnId,
        method: &'static str,
        params: Value,
        waiting: Waiting,
    ) -> AskId {
        let ask = self.ask(waiting, Dest::Client(conn));
        self.out.push(Effect::Client(
            conn,
            ToClient::Ask {
                ask,
                method,
                params,
            },
        ));
        ask
    }

    /// Takes back a request sent to a client (another answered first); its wait is dropped.
    pub fn withdraw(&mut self, conn: ConnId, ask: AskId) {
        if self.asks.remove(&ask).is_some() {
            self.out.push(Effect::Client(conn, ToClient::Withdraw(ask)));
        }
    }

    /// Replaces an open connection's grant (access, when `access.toml` changed or a desk
    /// decided); later requests are gated by it. A grant that changed is told to the connection
    /// whole (`_ai.localix/access/changed`, S1), so a client offers nothing it no longer may do.
    pub fn regrant(&mut self, conn: ConnId, grant: DeviceGrant) {
        if self
            .peers
            .get(conn)
            .is_none_or(|peer| *peer.grant() == grant)
        {
            return;
        }
        let told = AccessChanged {
            access: grant.clone(),
        };
        self.peers.regrant(conn, grant);
        self.tell([conn], AccessChangedNote::NAME, &told);
    }
}

/// Whether `peer` may be sent `method`: standard ACP always; the extension's only when it
/// advertised the extension.
fn hears(peer: &Peer, method: &str) -> bool {
    !method.starts_with(METHOD_PREFIX) || peer.speaks_extension()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::harnesses::Pool;

    /// A world with a plain client (1) and one that advertised the extension (2).
    fn world() -> World {
        let mut world = World::new("0".to_owned(), Pool::new(Vec::new(), None), 1, 0);
        for (conn, speaks) in [(1, crate::Speaks::Plain), (2, crate::Speaks::Extension)] {
            world.peers.open(ConnId::new(conn), DeviceGrant::owner());
            world.peers.initialized(ConnId::new(conn), speaks);
        }
        world
    }

    fn told(world: &World) -> Vec<(ConnId, &'static str)> {
        world
            .out
            .iter()
            .filter_map(|effect| {
                let Effect::Client(conn, ToClient::Notify { method, .. }) = effect else {
                    return None;
                };
                Some((*conn, *method))
            })
            .collect()
    }

    /// A plain client is sent standard notifications alone; one that advertised the extension is
    /// sent ours too (ACP v2 extensibility: no peer support is inferred).
    #[test]
    fn only_a_client_that_advertised_the_extension_is_sent_its_notifications() {
        let mut world = world();
        for conn in [1, 2] {
            world.notify(ConnId::new(conn), "session/update", Value::Null);
            world.notify(
                ConnId::new(conn),
                "_ai.localix/sessions/changed",
                Value::Null,
            );
        }
        assert_eq!(
            told(&world),
            [
                (ConnId::new(1), "session/update"),
                (ConnId::new(2), "session/update"),
                (ConnId::new(2), "_ai.localix/sessions/changed"),
            ]
        );
    }

    /// A grant that changed is told whole to a client that advertised the extension, once; the
    /// same grant again is not told, and a plain client is never sent it (S1).
    #[test]
    fn a_changed_grant_is_told_to_its_connection_once() {
        let mut world = world();
        let mut viewer = DeviceGrant::owner();
        viewer.decisions = viewer.decisions.with(
            localixd_contracts::access::Capability::SessionsPrompt,
            localixd_contracts::access::Decision::Deny,
        );
        for _ in 0..2 {
            for conn in [1, 2] {
                world.regrant(ConnId::new(conn), viewer.clone());
            }
        }
        world.regrant(ConnId::new(3), viewer.clone());
        assert_eq!(
            told(&world),
            [(ConnId::new(2), "_ai.localix/access/changed")]
        );
        let sent = world.out.iter().find_map(|effect| {
            if let Effect::Client(_, ToClient::Notify { params, .. }) = effect {
                return Some(params.clone());
            }
            None
        });
        let back: AccessChanged = serde_json::from_str(sent.unwrap().as_str()).unwrap();
        assert_eq!(back.access, viewer);
        assert_eq!(world.peers.get(ConnId::new(1)).unwrap().grant(), &viewer);
    }
}
