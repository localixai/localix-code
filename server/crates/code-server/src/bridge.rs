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

/// One call: what the relay says, as the session service hears it.
fn call<'a, T: 'a>(
    said: impl Future<Output = Result<T, Refused>> + Send + 'a,
) -> UpstreamCall<'a, Relayed<T>> {
    Box::pin(async move {
        match said.await {
            Ok(answer) => Relayed::Answer(answer),
            Err(Refused::Status(code)) => Relayed::Refused(code),
            Err(Refused::Unavailable) => Relayed::Unreachable,
        }
    })
}

/// `400`: what the page sent names nothing the relay has.
const MALFORMED: Refused = Refused::Status(400);

fn to_relay_device(device: &DeviceId) -> Result<relay_domain::DeviceId, Refused> {
    relay_domain::DeviceId::parse(device.as_str()).ok_or(MALFORMED)
}

fn to_relay_purpose(purpose: &Purpose) -> Result<relay_domain::Purpose, Refused> {
    match purpose {
        Purpose::Enroll => Ok(relay_domain::Purpose::Enroll),
        Purpose::Connect(dev) => Ok(relay_domain::Purpose::Connect(to_relay_device(dev)?)),
    }
}

/// Each call is the relay's own, for the account whose page token it admits first.
impl session_application::Relay for InProcessRelay {
    fn machines<'a>(&'a self, token: &'a str) -> UpstreamCall<'a, Relayed<Vec<u8>>> {
        call(async move {
            let admitted = self.relay.admit_page_token(token).await?;
            let body = self.relay.machines_of(&admitted).await?;
            Ok(body.into_bytes())
        })
    }

    fn log<'a>(&'a self, token: &'a str, after: &'a str) -> UpstreamCall<'a, Relayed<Vec<u8>>> {
        call(async move {
            let after = after.parse::<u64>().map_err(|_not_a_number| MALFORMED)?;
            let admitted = self.relay.admit_page_token(token).await?;
            let body = self.relay.log_page(&admitted, after).await?;
            Ok(body.into_bytes())
        })
    }

    fn ticket<'a>(
        &'a self,
        token: &'a str,
        purpose: &'a Purpose,
    ) -> UpstreamCall<'a, Relayed<(String, u64)>> {
        call(async move {
            let purpose = to_relay_purpose(purpose)?;
            let admitted = self.relay.admit_page_token(token).await?;
            let issued = self.relay.issue_ticket(&admitted, purpose, &self.origin);
            let (bytes, expires_in) = issued.await?;
            Ok((URL_SAFE_NO_PAD.encode(bytes), expires_in))
        })
    }

    fn renew<'a>(&'a self, token: &'a str, device: &'a DeviceId) -> UpstreamCall<'a, Relayed<u64>> {
        call(async move {
            let device = to_relay_device(device)?;
            let admitted = self.relay.admit_page_token(token).await?;
            self.relay.renew(&admitted, &device)
        })
    }

    fn computers<'a>(
        &'a self,
        token: &'a str,
        wait: Option<&'a str>,
    ) -> UpstreamCall<'a, Relayed<Listed>> {
        call(async move {
            let admitted = self.relay.admit_page_token(token).await?;
            let list = self.relay.computers_of(&admitted, wait).await?;
            Ok(Listed {
                revision: Some(list.revision),
                body: list.body.map(String::into_bytes),
            })
        })
    }

    fn forget<'a>(&'a self, token: &'a str, device: &'a DeviceId) -> UpstreamCall<'a, Relayed<()>> {
        call(async move {
            let device = to_relay_device(device)?;
            let admitted = self.relay.admit_page_token(token).await?;
            let forgotten = self.relay.forget_computer(&admitted.account, &device);
            forgotten.await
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
