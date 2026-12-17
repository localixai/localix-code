//! The relay's view of the issuer (docs/RELAY.md, "Admission"): its discovery document,
//! whose `issuer` must be the one configured (OpenID Connect Discovery 4.3), then the RSA keys of
//! its `jwks_uri`. Fetched only when the relay asks, which it does on first use and on a `kid` it
//! does not know, at most once per gap; a failure is logged with its cause and answered as none.

use crate::jwks::Jwks;
use relay_application::{IssuerKey, IssuerKeys, KeysCall};
use serde::Deserialize;
use std::time::Duration;

/// How long a fetch of the issuer's keys may take.
const DEADLINE: Duration = Duration::from_secs(10);

/// Why the keys could not be fetched.
#[derive(Debug)]
pub enum IssuerError {
    /// The issuer did not answer, or answered something unreadable.
    Unreachable(reqwest::Error),
    /// Its discovery names another issuer.
    OtherIssuer(String),
}

impl std::fmt::Display for IssuerError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Unreachable(e) => write!(f, "the issuer did not answer: {e}"),
            Self::OtherIssuer(named) => write!(f, "the discovery names the issuer {named}"),
        }
    }
}

impl std::error::Error for IssuerError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Unreachable(e) => Some(e),
            Self::OtherIssuer(_) => None,
        }
    }
}

impl From<reqwest::Error> for IssuerError {
    fn from(e: reqwest::Error) -> Self {
        Self::Unreachable(e)
    }
}

#[derive(Deserialize)]
struct Discovery {
    issuer: String,
    jwks_uri: String,
}

/// The issuer's published keys, over HTTPS.
#[derive(Debug)]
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
        let discovery: Discovery = self
            .http
            .get(url)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        if discovery.issuer != self.issuer {
            return Err(IssuerError::OtherIssuer(discovery.issuer));
        }
        let jwks: Jwks = self
            .http
            .get(&discovery.jwks_uri)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        let rsa = jwks.keys.into_iter().filter(|k| k.kty == "RSA");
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
    fn fetch(&self) -> KeysCall<'_> {
        Box::pin(async move {
            match self.keys().await {
                Ok(keys) => Some(keys),
                Err(error) => {
                    tracing::error!(%error, "the issuer's keys could not be fetched");
                    None
                }
            }
        })
    }
}
