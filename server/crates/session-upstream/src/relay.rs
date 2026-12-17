//! The relay as the session service asks it for a page (docs/RELAY.md, "Pages"): with the account's
//! token as the bearer, the page's origin in `Origin` for a ticket, and nothing of the page's own
//! request (no cookie, no header of its) ever passed on.

use crate::trail;
use reqwest::{Client, RequestBuilder};
use session_application::{Relay, Relayed, UpstreamCall};
use session_domain::{DeviceId, Purpose};
use session_wire::{read_renewed, read_ticket, renew_body, ticket_ask_body};
use std::time::Duration;

/// The relay over HTTPS.
#[derive(Clone, Debug)]
pub struct HttpRelay {
    http: Client,
    base: String,
    origin: String,
}

impl HttpRelay {
    /// The relay at `base` (its address), asked for pages of `origin`, each call within `deadline`.
    ///
    /// # Errors
    /// When the HTTP client cannot be built.
    pub fn new(base: &str, origin: &str, deadline: Duration) -> Result<Self, reqwest::Error> {
        let http = Client::builder()
            .timeout(deadline)
            .user_agent("localix-code-session")
            .build()?;
        Ok(Self {
            http,
            base: base.trim_end_matches('/').to_owned(),
            origin: origin.to_owned(),
        })
    }

    /// The relay's answer to `request`: `200`'s body, another status, or none.
    async fn asked(request: RequestBuilder, token: &str) -> Relayed<Vec<u8>> {
        let sent = request.bearer_auth(token).send().await;
        let Ok(response) = sent.map_err(|error| trail::relay_silent(&error)) else {
            return Relayed::Unreachable;
        };
        let status = response.status();
        if !status.is_success() {
            trail::relay_refused(status.as_u16());
            return Relayed::Refused(status.as_u16());
        }
        match response.bytes().await {
            Ok(body) => Relayed::Answer(body.to_vec()),
            Err(error) => {
                trail::relay_broke(&error);
                Relayed::Unreachable
            }
        }
    }

    fn post(&self, path: &str, body: Vec<u8>) -> RequestBuilder {
        self.http
            .post(format!("{}{path}", self.base))
            .header("origin", &self.origin)
            .header("content-type", "application/json")
            .body(body)
    }
}

/// An answer read by `read`; one that does not read is the relay's fault, as if it had not answered.
fn read<T>(answer: Relayed<Vec<u8>>, read: impl FnOnce(&[u8]) -> Option<T>) -> Relayed<T> {
    match answer {
        Relayed::Answer(body) => read(&body).map_or(Relayed::Unreachable, Relayed::Answer),
        Relayed::Refused(status) => Relayed::Refused(status),
        Relayed::Unreachable => Relayed::Unreachable,
    }
}

impl Relay for HttpRelay {
    fn machines<'a>(&'a self, token: &'a str) -> UpstreamCall<'a, Relayed<Vec<u8>>> {
        Box::pin(Self::asked(
            self.http.get(format!("{}/v1/machines", self.base)),
            token,
        ))
    }

    fn log<'a>(&'a self, token: &'a str, after: &'a str) -> UpstreamCall<'a, Relayed<Vec<u8>>> {
        let request = self
            .http
            .get(format!("{}/v1/log", self.base))
            .query(&[("after", after)]);
        Box::pin(Self::asked(request, token))
    }

    fn ticket<'a>(
        &'a self,
        token: &'a str,
        purpose: &'a Purpose,
    ) -> UpstreamCall<'a, Relayed<(String, u64)>> {
        let request = self.post("/v1/ticket", ticket_ask_body(purpose));
        Box::pin(async move { read(Self::asked(request, token).await, read_ticket) })
    }

    fn renew<'a>(&'a self, token: &'a str, device: &'a DeviceId) -> UpstreamCall<'a, Relayed<u64>> {
        let request = self.post("/v1/renew", renew_body(device));
        Box::pin(async move { read(Self::asked(request, token).await, read_renewed) })
    }

    fn computers<'a>(&'a self, token: &'a str) -> UpstreamCall<'a, Relayed<Vec<u8>>> {
        Box::pin(Self::asked(
            self.http.get(format!("{}/v1/computers", self.base)),
            token,
        ))
    }

    fn forget<'a>(&'a self, token: &'a str, device: &'a DeviceId) -> UpstreamCall<'a, Relayed<()>> {
        let url = format!("{}/v1/computers/{}", self.base, device.as_str());
        let request = self.http.delete(url);
        Box::pin(async move { read(Self::asked(request, token).await, |_empty| Some(())) })
    }
}
