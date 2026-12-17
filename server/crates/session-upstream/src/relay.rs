//! The relay as the session service asks it for a page (docs/RELAY.md, "Pages"): with the account's
//! token as the bearer, the page's origin in `Origin` for a ticket, and nothing of the page's own
//! request (no cookie, no header of its) ever passed on. A request for the computers that waits
//! for them to change is given as long as the relay holds it.

use crate::trail;
use reqwest::redirect::Policy;
use reqwest::{Client, RequestBuilder, Response, StatusCode};
use session_application::{Listed, Relay, Relayed, UpstreamCall};
use session_domain::{DeviceId, Purpose};
use session_wire::{read_renewed, read_ticket, renew_body, ticket_ask_body};
use std::time::Duration;

/// How much longer than the deadline a request for the computers that waits may last: past the
/// longest the relay holds one (25 s by default, docs/RELAY.md "Computers").
const HELD: Duration = Duration::from_secs(60);
/// How long establishing a TCP/TLS connection to the relay may take.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
/// The largest response body accepted from the relay.
const MAX_BODY: usize = 4 * 1024 * 1024;

/// Reads `response` up to `MAX_BODY` bytes.
async fn read_bounded(mut response: Response) -> Option<Vec<u8>> {
    if response
        .content_length()
        .is_some_and(|n| usize::try_from(n).map_or(true, |n| n > MAX_BODY))
    {
        trail::relay_too_large();
        return None;
    }
    let mut out = Vec::new();
    loop {
        match response.chunk().await {
            Ok(Some(chunk)) => {
                if out.len().saturating_add(chunk.len()) > MAX_BODY {
                    trail::relay_too_large();
                    return None;
                }
                out.extend_from_slice(&chunk);
            }
            Ok(None) => return Some(out),
            Err(error) => {
                trail::relay_broke(&error);
                return None;
            }
        }
    }
}

/// The relay over HTTPS.
#[derive(Clone, Debug)]
pub struct HttpRelay {
    http: Client,
    base: String,
    origin: String,
    deadline: Duration,
}

impl HttpRelay {
    /// The relay at `base` (its address), asked for pages of `origin`, each call within `deadline`.
    ///
    /// # Errors
    /// When the HTTP client cannot be built.
    pub fn new(base: &str, origin: &str, deadline: Duration) -> Result<Self, reqwest::Error> {
        let http = Client::builder()
            .redirect(Policy::none())
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(deadline)
            .user_agent("localix-code-session")
            .build()?;
        Ok(Self {
            http,
            base: base.trim_end_matches('/').to_owned(),
            origin: origin.to_owned(),
            deadline,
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
        read_bounded(response)
            .await
            .map_or(Relayed::Unreachable, Relayed::Answer)
    }

    /// The relay's answer to a request for the computers: `200` with its revision and body, `304`
    /// with its revision alone, another status, or none.
    async fn listed(request: RequestBuilder, token: &str) -> Relayed<Listed> {
        let sent = request.bearer_auth(token).send().await;
        let Ok(response) = sent.map_err(|error| trail::relay_silent(&error)) else {
            return Relayed::Unreachable;
        };
        let status = response.status();
        let revision = response
            .headers()
            .get("revision")
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned);
        if status == StatusCode::NOT_MODIFIED {
            return Relayed::Answer(Listed {
                revision,
                body: None,
            });
        }
        if !status.is_success() {
            trail::relay_refused(status.as_u16());
            return Relayed::Refused(status.as_u16());
        }
        read_bounded(response)
            .await
            .map_or(Relayed::Unreachable, |body| {
                Relayed::Answer(Listed {
                    revision,
                    body: Some(body),
                })
            })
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

    fn computers<'a>(
        &'a self,
        token: &'a str,
        wait: Option<&'a str>,
    ) -> UpstreamCall<'a, Relayed<Listed>> {
        let mut request = self.http.get(format!("{}/v1/computers", self.base));
        if let Some(wait) = wait {
            // Held by the relay up to its bound: this call may last as long, and the deadline of
            // every other call after it.
            request = request
                .query(&[("wait", wait)])
                .timeout(self.deadline.saturating_add(HELD));
        }
        Box::pin(Self::listed(request, token))
    }

    fn forget<'a>(&'a self, token: &'a str, device: &'a DeviceId) -> UpstreamCall<'a, Relayed<()>> {
        let url = format!("{}/v1/computers/{}", self.base, device.as_str());
        let request = self.http.delete(url);
        Box::pin(async move { read(Self::asked(request, token).await, |_empty| Some(())) })
    }
}
