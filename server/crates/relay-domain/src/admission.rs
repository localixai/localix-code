//! Who may use the relay (docs/RELAY.md, "Admission"): an access token of the configured issuer
//! (RFC 9068), its signature checked by an adapter against the issuer's published keys, whose
//! claims name the relay's own address as their audience (RFC 8707), a client on the allow-list
//! and a time not yet passed. The issuer's keys are read at start, again on a token signed by a
//! key the relay does not know and before a token is judged once they are ten minutes old, at most
//! once per gap: a token can make the relay ask, never make it ask often (LS-EVT-1: an event, never
//! a period).

use crate::{ClientId, DeviceId, Sub, Timestamp};
use crate::{Moment, Span};
use alloc::string::String;
use alloc::vec::Vec;

/// The relay's address, `https://host[:port]` and a path under it or none, or `http://` on a
/// loopback host: what its tokens' `aud` must be, what every proof is bound to, and what its
/// endpoints are under (`<address>/v1/link`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Address {
    text: String,
    /// Where the path starts in `text`: its length when there is none.
    path_at: usize,
}

impl Address {
    /// `text` as an address: a scheme, a host and an optional port, then a path or nothing, at
    /// most 255 bytes. A path is `/` and segments of lower-case letters, digits, `-`, `.`, `_` and
    /// `~`, none of them empty, `.` or `..`; so no last `/`, query or fragment. `http` only with
    /// `127.0.0.1`, `[::1]` or `localhost`.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        let (secure, rest) = match text.strip_prefix("https://") {
            Some(rest) => (true, rest),
            None => (false, text.strip_prefix("http://")?),
        };
        let (authority, path) = rest.find('/').map_or((rest, ""), |at| rest.split_at(at));
        let host = host_of(authority)?;
        let loopback = matches!(host, "127.0.0.1" | "[::1]" | "localhost");
        let fits = text.len() <= 255 && (secure || loopback) && is_path(path);
        fits.then(|| Self {
            text: String::from(text),
            path_at: text.len() - path.len(),
        })
    }

    /// The address as it is written.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.text
    }

    /// Its path, `/relay`, or empty: the prefix of every endpoint.
    #[must_use]
    pub fn path(&self) -> &str {
        self.text.get(self.path_at..).unwrap_or("")
    }
}

/// Whether `path` is empty, or `/` and segments of lower-case letters, digits, `-`, `.`, `_`
/// and `~`, none of them empty, `.` or `..`.
fn is_path(path: &str) -> bool {
    path.is_empty()
        || path.strip_prefix('/').is_some_and(|segments| {
            segments.split('/').all(|segment| {
                !matches!(segment, "" | "." | "..")
                    && segment.bytes().all(|b| {
                        b.is_ascii_lowercase() || b.is_ascii_digit() || b"-._~".contains(&b)
                    })
            })
        })
}

/// The host of an authority `host[:port]` with nothing else in it: a name, or an IPv6 literal in
/// brackets.
fn host_of(authority: &str) -> Option<&str> {
    let (host, port) = if authority.starts_with('[') {
        let end = authority.find(']')?;
        let after = authority.get(end + 1..)?;
        let port = if after.is_empty() {
            after
        } else {
            after.strip_prefix(':')?
        };
        (authority.get(..=end)?, port)
    } else {
        authority.split_once(':').unwrap_or((authority, ""))
    };
    let named = host
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-');
    let literal = host.len() > 2
        && host.starts_with('[')
        && host
            .bytes()
            .all(|b| b.is_ascii_hexdigit() || b"[]:".contains(&b));
    let port_ok = port.is_empty() || (port.len() <= 5 && port.bytes().all(|b| b.is_ascii_digit()));
    (!host.is_empty() && (named || literal) && port_ok).then_some(host)
}

/// The claims of an access token whose signature checked out, as the relay judges them.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TokenClaims {
    /// `iss`.
    pub iss: String,
    /// `aud`: one audience, or several.
    pub aud: Vec<String>,
    /// `client_id`.
    pub client_id: String,
    /// `sub`: the account.
    pub sub: String,
    /// `exp`, seconds since the epoch.
    pub exp: u64,
    /// `gid`: the grant (the sign-in) the token was issued under, when the issuer names one.
    pub gid: Option<String>,
}

/// Why a connection is not admitted. All but `KeysUnavailable` are a 401.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Refusal {
    /// No bearer token.
    NoToken,
    /// Not a token of the issuer's: malformed, another algorithm or header, a bad signature.
    BadToken,
    /// Signed by a key the issuer does not publish.
    UnknownKey,
    /// Past its `exp`.
    Expired,
    /// Another issuer.
    OtherIssuer,
    /// For another audience than the relay.
    OtherAudience,
    /// A client not on the relay's list.
    OtherClient,
    /// The issuer's keys could not be read yet: nothing can be checked (503).
    KeysUnavailable,
}

impl Refusal {
    /// The name of the reason in logs and metrics.
    #[must_use]
    pub const fn label(self) -> &'static str {
        match self {
            Self::NoToken => "no_token",
            Self::BadToken => "bad_token",
            Self::UnknownKey => "unknown_key",
            Self::Expired => "expired",
            Self::OtherIssuer => "issuer",
            Self::OtherAudience => "audience",
            Self::OtherClient => "client",
            Self::KeysUnavailable => "keys_unavailable",
        }
    }
}

/// Whom the relay admits.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Policy {
    /// The issuer whose tokens are taken.
    pub issuer: String,
    /// The relay's own address: the tokens' audience.
    pub address: Address,
    /// The clients whose tokens are taken.
    pub clients: Vec<ClientId>,
    /// The clients of the pages (`code-web`, the session service's; `localix-web`, the app's),
    /// whose tokens are taken only for a page's few requests (docs/RELAY.md, "Pages"); none when
    /// the relay serves no page.
    pub pages: Vec<ClientId>,
    /// MCP resource addresses whose user access tokens are admitted for listing computers and
    /// connecting to machines (`GET /v1/machines`, `GET /v1/computers`, `GET /v1/connect/<device>`).
    pub mcp_resources: Vec<Address>,
    /// The devices of the servers behind those addresses: the only ones that may open a stream
    /// with such a token (docs/RELAY.md, "MCP servers").
    pub mcp_devices: Vec<DeviceId>,
}

impl Policy {
    /// The account a device's token with `claims` speaks for at `now`, or why it does not.
    ///
    /// # Errors
    /// The first `Refusal` the claims earn; a page's token is `OtherClient`.
    pub fn admit(&self, claims: &TokenClaims, now: Timestamp) -> Result<Sub, Refusal> {
        let listed = self.clients.iter().any(|c| c.as_str() == claims.client_id);
        self.judge(claims, now, listed)
    }

    /// The account a page's token with `claims` speaks for at `now`, or why it does not.
    ///
    /// # Errors
    /// The first `Refusal` the claims earn; a device's token is `OtherClient`.
    pub fn admit_page(&self, claims: &TokenClaims, now: Timestamp) -> Result<Sub, Refusal> {
        let page = self.pages.iter().any(|c| c.as_str() == claims.client_id);
        self.judge(claims, now, page)
    }

    /// The account an MCP resource's user token with `claims` speaks for at `now`, or why it does
    /// not. Any dynamically registered client of the issuer is accepted when its `aud` names one
    /// of `mcp_resources` and its `sub` names a person (`sub != client_id`).
    ///
    /// # Errors
    /// The first `Refusal` the claims earn; `OtherAudience` when no MCP resource matches.
    pub fn admit_mcp(&self, claims: &TokenClaims, now: Timestamp) -> Result<Sub, Refusal> {
        if claims.iss != self.issuer {
            return Err(Refusal::OtherIssuer);
        }
        let matches = self
            .mcp_resources
            .iter()
            .any(|res| claims.aud.iter().any(|a| a == res.as_str()));
        if !matches {
            return Err(Refusal::OtherAudience);
        }
        if claims.sub.is_empty() || claims.sub == claims.client_id {
            return Err(Refusal::OtherClient);
        }
        if Timestamp::from_secs(claims.exp).has_passed(now) {
            return Err(Refusal::Expired);
        }
        Ok(Sub::new(claims.sub.as_str()))
    }

    /// Whether `device`, proven, may open a stream with an MCP resource's token: the server the
    /// token is meant for acts on it, and nobody who only holds one.
    #[must_use]
    pub fn is_mcp_server(&self, device: &DeviceId) -> bool {
        self.mcp_devices.contains(device)
    }

    /// The claims judged in order, the client already found on the list or not.
    fn judge(&self, claims: &TokenClaims, now: Timestamp, listed: bool) -> Result<Sub, Refusal> {
        if claims.iss != self.issuer {
            return Err(Refusal::OtherIssuer);
        }
        if !claims.aud.iter().any(|a| a == self.address.as_str()) {
            return Err(Refusal::OtherAudience);
        }
        if !listed {
            return Err(Refusal::OtherClient);
        }
        if Timestamp::from_secs(claims.exp).has_passed(now) {
            return Err(Refusal::Expired);
        }
        if claims.sub.is_empty() {
            return Err(Refusal::BadToken);
        }
        Ok(Sub::new(claims.sub.as_str()))
    }
}

/// When the issuer's keys may be read again: on first use, then at most once per `gap`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct KeyRefresh {
    last: Option<Moment>,
    gap: Span,
}

impl KeyRefresh {
    /// Never read yet; then at most once per `gap`.
    #[must_use]
    pub const fn new(gap: Span) -> Self {
        Self { last: None, gap }
    }

    /// Whether a read may start at `now`; when it may, it is counted as started.
    pub fn claim(&mut self, now: Moment) -> bool {
        let may = self.last.is_none_or(|l| l.after(self.gap).has_passed(now));
        if may {
            self.last = Some(now);
        }
        may
    }
}

#[cfg(test)]
#[path = "admission_tests.rs"]
mod tests;
