//! RAII ownership of an upgraded WebSocket (`HeldWs`): carries the socket together with its open
//! semaphore permit, its `relay_connections_open` gauge guard, and any page grant watch so moving
//! a socket through `Joining` or `Deliver` into `pump::End` never frees permits early, skews the
//! open gauge, or drops a page's grant enforcement.

use crate::fate::Watch;
use crate::metrics::Endpoint;
use crate::relay::Relay;
use crate::socket::{Ws, close};
use relay_domain::Close;
use std::sync::Arc;
use tokio::sync::OwnedSemaphorePermit;

/// Decrements `relay_connections_open` when the upgraded socket ends.
pub(crate) struct OpenGuard {
    relay: Arc<Relay>,
}

impl OpenGuard {
    fn new(relay: Arc<Relay>, endpoint: Endpoint) -> Self {
        relay.metrics.connected(endpoint);
        Self { relay }
    }
}

impl Drop for OpenGuard {
    fn drop(&mut self) {
        self.relay.metrics.disconnected();
    }
}

/// The guards that must outlive an upgraded WebSocket until its close handshake finishes.
pub(crate) struct WsGuard {
    _permit: OwnedSemaphorePermit,
    open: Option<OpenGuard>,
    grant: Option<Watch>,
}

/// An upgraded WebSocket paired with the guards that govern its lifetime.
pub(crate) struct HeldWs {
    pub(crate) ws: Ws,
    guard: WsGuard,
}

impl HeldWs {
    /// Wraps a freshly upgraded WebSocket with its connection semaphore permit.
    pub(crate) const fn new(ws: Ws, permit: OwnedSemaphorePermit) -> Self {
        Self {
            ws,
            guard: WsGuard {
                _permit: permit,
                open: None,
                grant: None,
            },
        }
    }

    /// Counts this WebSocket as open for `endpoint` until `HeldWs` (or its `WsGuard`) drops.
    pub(crate) fn mark_open(&mut self, relay: Arc<Relay>, endpoint: Endpoint) {
        self.guard.open = Some(OpenGuard::new(relay, endpoint));
    }

    /// Holds the page grant watch for the lifetime of this socket; why the socket ends already,
    /// when its grant ended while it was opening.
    pub(crate) fn hold_grant(&mut self, watch: Watch) -> Option<Close> {
        self.guard.grant.insert(watch).verdict()
    }

    /// Takes the page grant watch so the socket's task watches grant renewal and revocation itself.
    pub(crate) fn take_grant(&mut self) -> Option<Watch> {
        self.guard.grant.take()
    }

    /// Resolves when this socket's page grant is revoked (never resolves for non-grant sockets).
    pub(crate) async fn wait_grant_revoked(&mut self) {
        match self.guard.grant.as_mut() {
            Some(watch) => watch.wait_revoked().await,
            None => std::future::pending().await,
        }
    }

    /// Splits into the raw WebSocket and the guards that must be held until closing finishes.
    pub(crate) fn into_parts(self) -> (Ws, WsGuard) {
        (self.ws, self.guard)
    }

    /// Closes the WebSocket with `why`, releasing permits and gauges only once closed.
    pub(crate) async fn close(self, why: Close) {
        let (ws, guard) = self.into_parts();
        close(ws, why).await;
        drop(guard);
    }
}

impl WsGuard {
    /// Takes the page grant watch, if this socket was opened under a page grant.
    pub(crate) fn take_grant(&mut self) -> Option<Watch> {
        self.grant.take()
    }
}
