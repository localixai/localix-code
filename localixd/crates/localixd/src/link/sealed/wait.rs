//! What a served stream's carrier waits for: one wait over everything that may come next, the most
//! pressing first.

use std::io;

use localixd_e2e::Body;
use tokio::sync::mpsc;

use super::conn::{recv, reserve};
use super::streams::StreamEvent;
use super::{Carrier, send};
use crate::link::stream::Order;

/// What woke the carrier.
pub(super) enum Woke {
    Failed(bool),
    Revoked(bool),
    Order(Option<Order>),
    /// No `acp` channel in time.
    Silent,
    /// The device took nothing of what waits for it in time.
    Late,
    /// Grants changed while ports or files are open.
    Regranted,
    Room(Option<mpsc::OwnedPermit<io::Result<String>>>),
    Body(Option<Body>),
    Line(Option<String>),
    Stream(Option<StreamEvent>),
}

impl Carrier {
    /// What comes first: the reader's failure, a revocation, the keeper's word, the end of the
    /// time a stream may go with no `acp` channel or its device may take nothing of what waits,
    /// changed grants while ports or files are open, room in the core's input for a waiting
    /// message, an opened record (none while a message waits), the core's answer, or a port's or a
    /// file's bytes: what a person waits for goes before a film.
    pub(super) async fn woke(&mut self) -> Woke {
        let (waiting, silent) = (!self.inbound.is_empty(), self.conn.is_none());
        let streams = self.any_stream();
        let (to_core, from_core) = match self.conn.as_mut() {
            Some(conn) => (conn.to_core.clone(), Some(&mut conn.from_core)),
            None => (None, None),
        };
        tokio::select! {
            biased;
            failed = &mut self.ways.failure => Woke::Failed(failed.is_ok()),
            revoked = send::revoked(&mut self.ways.revoked) => Woke::Revoked(revoked),
            order = self.ways.orders.recv() => Woke::Order(order),
            () = tokio::time::sleep_until(self.acp_by), if silent => Woke::Silent,
            () = self.behind.late() => Woke::Late,
            () = self.regranted.notified(), if streams => Woke::Regranted,
            permit = reserve(to_core.as_ref()), if waiting => Woke::Room(permit),
            body = self.bodies.recv(), if !waiting => Woke::Body(body),
            line = recv(from_core) => Woke::Line(line),
            event = self.streams.1.recv() => Woke::Stream(event),
        }
    }
}
