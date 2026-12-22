//! The relay's view of the issuer (docs/RELAY.md, "Admission"): its discovery document,
//! whose `issuer` must be the one configured (OpenID Connect Discovery 4.3), then the RSA keys of
//! its `jwks_uri`. Fetched only when the relay asks: on first use, on a `kid` it does not know and
//! once the keys it holds are ten minutes old, at most once per gap. A fetch runs to its end in a
//! task of its own, so a request that hangs up does not end it; a failure is logged with its cause
//! and answered as none.

use crate::jwks::Jwks;
use relay_application::{IssuerKey, IssuerKeys, KeysTaken};
use reqwest::redirect::Policy;
use serde::Deserialize;
use std::time::Duration;

/// How long a fetch of the issuer's keys may take.
const DEADLINE: Duration = Duration::from_secs(10);
/// How long establishing a TCP/TLS connection to the issuer may take.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
/// The largest discovery document body accepted.
const MAX_DISCOVERY: usize = 64 * 1024;
/// The largest JWKS body accepted.
const MAX_JWKS: usize = 256 * 1024;

/// Why the keys could not be fetched.
#[derive(Debug)]
pub enum IssuerError {
    /// The issuer did not answer, or answered something unreadable.
    Unreachable(reqwest::Error),
    /// Its discovery names another issuer.
    OtherIssuer(String),
    /// Its response exceeded the size cap.
    TooLarge,
    /// Its response was not valid JSON.
    Malformed(serde_json::Error),
}

impl std::fmt::Display for IssuerError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Unreachable(e) => write!(f, "the issuer did not answer: {e}"),
            Self::OtherIssuer(named) => write!(f, "the discovery names the issuer {named}"),
            Self::TooLarge => write!(f, "the issuer's answer exceeded the size cap"),
            Self::Malformed(e) => write!(f, "the issuer's answer could not be read: {e}"),
        }
    }
}

impl std::error::Error for IssuerError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Unreachable(e) => Some(e),
            Self::Malformed(e) => Some(e),
            Self::OtherIssuer(_) | Self::TooLarge => None,
        }
    }
}

impl From<reqwest::Error> for IssuerError {
    fn from(e: reqwest::Error) -> Self {
        Self::Unreachable(e)
    }
}

/// Reads `response` up to `max` bytes.
async fn read_bounded(mut response: reqwest::Response, max: usize) -> Result<Vec<u8>, IssuerError> {
    if response
        .content_length()
        .is_some_and(|n| usize::try_from(n).map_or(true, |n| n > max))
    {
        return Err(IssuerError::TooLarge);
    }
    let mut out = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        if out.len().saturating_add(chunk.len()) > max {
            return Err(IssuerError::TooLarge);
        }
        out.extend_from_slice(&chunk);
    }
    Ok(out)
}

#[derive(Deserialize)]
struct Discovery {
    issuer: String,
    jwks_uri: String,
}

/// The issuer's published keys, over HTTPS.
#[derive(Clone, Debug)]
pub struct IssuerJwks {
    http: reqwest::Client,
    issuer: String,
}

impl IssuerJwks {
    /// The keys of `issuer`; discovery is at `{issuer}/.well-known/openid-configuration`.
    ///
    /// # Errors
    /// When the HTTP client cannot be built.
    pub fn new(issuer: &str) -> Result<Self, IssuerError> {
        let http = reqwest::Client::builder()
            .redirect(Policy::none())
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(DEADLINE)
            .user_agent("localix-relay")
            .build()?;
        Ok(Self {
            http,
            issuer: issuer.trim_end_matches('/').to_owned(),
        })
    }

    async fn keys(&self) -> Result<Vec<IssuerKey>, IssuerError> {
        let url = format!("{}/.well-known/openid-configuration", self.issuer);
        let resp = self.http.get(url).send().await?.error_for_status()?;
        let body = read_bounded(resp, MAX_DISCOVERY).await?;
        let discovery: Discovery = serde_json::from_slice(&body).map_err(IssuerError::Malformed)?;
        if discovery.issuer != self.issuer {
            return Err(IssuerError::OtherIssuer(discovery.issuer));
        }
        let resp = self
            .http
            .get(&discovery.jwks_uri)
            .send()
            .await?
            .error_for_status()?;
        let body = read_bounded(resp, MAX_JWKS).await?;
        let jwks: Jwks = serde_json::from_slice(&body).map_err(IssuerError::Malformed)?;
        let rsa = jwks.keys.into_iter().filter(|k| {
            k.kty == "RSA"
                && k.use_.as_deref().is_none_or(|u| u == "sig")
                && k.alg.as_deref().is_none_or(|a| a == "RS256")
        });
        Ok(rsa
            .filter_map(|k| {
                Some(IssuerKey {
                    kid: k.kid?,
                    n: k.n?,
                    e: k.e?,
                })
            })
            .collect())
    }
}

impl IssuerKeys for IssuerJwks {
    fn fetch(&self, taken: KeysTaken) {
        let issuer = self.clone();
        // Bounded by the client's deadline on each of its two requests.
        tokio::spawn(async move {
            taken(match issuer.keys().await {
                Ok(keys) => Some(keys),
                Err(error) => {
                    tracing::error!(%error, "the issuer's keys could not be fetched");
                    None
                }
            });
        });
    }
}
