//! The in-process bridge between `session-application` and `relay-http`:
//! - `InProcessRelay` implements `session_application::Relay` by calling `Relay`'s direct methods
//!   in memory (no HTTPS, no Cloudflare loop, no `HELD` margin hack) while still enforcing every
//!   bearer, grant, origin, and trust check.
//! - `RelayEvents` implements `session_application::SessionEvents` so sign-out, back-channel
//!   logout, and `invalid_grant` immediately close matching browser WebSockets in this process.

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use relay_http::{Refused, Relay};
use session_application::{Listed, Relayed, Revoked, SessionEvents, UpstreamCall};
use session_domain::{DeviceId, Purpose};
use std::sync::Arc;

/// In-process implementation of `session_application::Relay`.
pub(crate) struct InProcessRelay {
    relay: Arc<Relay>,
    origin: String,
}

impl InProcessRelay {
    /// Creates a bridge for browser sessions originating from `origin`.
    pub(crate) fn new(relay: Arc<Relay>, origin: String) -> Self {
        Self { relay, origin }
    }
}

fn map_err<T>(err: Refused) -> Relayed<T> {
    match err {
        Refused::Status(code) => Relayed::Refused(code),
        Refused::Unavailable => Relayed::Unreachable,
    }
}

fn to_relay_device(device: &DeviceId) -> Option<relay_domain::DeviceId> {
    relay_domain::DeviceId::parse(device.as_str())
}

fn to_relay_purpose(purpose: &Purpose) -> Option<relay_domain::Purpose> {
    match purpose {
        Purpose::Enroll => Some(relay_domain::Purpose::Enroll),
        Purpose::Connect(dev) => Some(relay_domain::Purpose::Connect(to_relay_device(dev)?)),
    }
}

impl session_application::Relay for InProcessRelay {
    fn machines<'a>(&'a self, token: &'a str) -> UpstreamCall<'a, Relayed<Vec<u8>>> {
        Box::pin(async move {
            let admitted = match self.relay.admit_page_token(token).await {
                Ok(a) => a,
                Err(e) => return map_err(e),
            };
            self.relay
                .machines_of(&admitted)
                .await
                .map_or_else(map_err, |body| Relayed::Answer(body.into_bytes()))
        })
    }

    fn log<'a>(&'a self, token: &'a str, after: &'a str) -> UpstreamCall<'a, Relayed<Vec<u8>>> {
        Box::pin(async move {
            let Ok(after_seq) = after.parse::<u64>() else {
                return Relayed::Refused(400);
            };
            let admitted = match self.relay.admit_page_token(token).await {
                Ok(a) => a,
                Err(e) => return map_err(e),
            };
            self.relay
                .log_page(&admitted, after_seq)
                .await
                .map_or_else(map_err, |body| Relayed::Answer(body.into_bytes()))
        })
    }

    fn ticket<'a>(
        &'a self,
        token: &'a str,
        purpose: &'a Purpose,
    ) -> UpstreamCall<'a, Relayed<(String, u64)>> {
        Box::pin(async move {
            let Some(relay_purpose) = to_relay_purpose(purpose) else {
                return Relayed::Refused(400);
            };
            let admitted = match self.relay.admit_page_token(token).await {
                Ok(a) => a,
                Err(e) => return map_err(e),
            };
            match self
                .relay
                .issue_ticket(&admitted, relay_purpose, &self.origin)
                .await
            {
                Ok((bytes, expires_in)) => {
                    Relayed::Answer((URL_SAFE_NO_PAD.encode(bytes), expires_in))
                }
                Err(e) => map_err(e),
            }
        })
    }

    fn renew<'a>(&'a self, token: &'a str, device: &'a DeviceId) -> UpstreamCall<'a, Relayed<u64>> {
        Box::pin(async move {
            let Some(relay_device) = to_relay_device(device) else {
                return Relayed::Refused(400);
            };
            let admitted = match self.relay.admit_page_token(token).await {
                Ok(a) => a,
                Err(e) => return map_err(e),
            };
            self.relay
                .renew(&admitted, &relay_device)
                .map_or_else(map_err, Relayed::Answer)
        })
    }

    fn computers<'a>(
        &'a self,
        token: &'a str,
        wait: Option<&'a str>,
    ) -> UpstreamCall<'a, Relayed<Listed>> {
        Box::pin(async move {
            let admitted = match self.relay.admit_page_token(token).await {
                Ok(a) => a,
                Err(e) => return map_err(e),
            };
            match self.relay.computers_of(&admitted, wait).await {
                Ok(list) => Relayed::Answer(Listed {
                    revision: Some(list.revision),
                    body: list.body.map(String::into_bytes),
                }),
                Err(e) => map_err(e),
            }
        })
    }

    fn forget<'a>(&'a self, token: &'a str, device: &'a DeviceId) -> UpstreamCall<'a, Relayed<()>> {
        Box::pin(async move {
            let Some(relay_device) = to_relay_device(device) else {
                return Relayed::Refused(400);
            };
            let admitted = match self.relay.admit_page_token(token).await {
                Ok(a) => a,
                Err(e) => return map_err(e),
            };
            self.relay
                .forget_computer(&admitted.account, &relay_device)
                .await
                .map_or_else(map_err, Relayed::Answer)
        })
    }
}

/// Immediately closes open page WebSockets in this process when sessions end.
pub(crate) struct RelayEvents {
    relay: Arc<Relay>,
}

impl RelayEvents {
    /// Creates a revocation hook targeting `relay`.
    pub(crate) fn new(relay: Arc<Relay>) -> Self {
        Self { relay }
    }
}

/// Applies one revocation event to `relay`.
pub(crate) fn apply_revocation(relay: &Relay, event: &Revoked) {
    let _closed = relay.revoke_session(event.sub.as_str(), event.grant_digest.as_ref());
}

impl SessionEvents for RelayEvents {
    fn revoked(&self, events: &[Revoked]) {
        for event in events {
            apply_revocation(&self.relay, event);
        }
    }
}
