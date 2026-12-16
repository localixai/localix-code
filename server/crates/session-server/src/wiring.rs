//! The wiring of the session service: the two secrets read from the environment (never from the
//! file, and the start refused without either), the adapters made from the configuration, and
//! the service and its routes.

use crate::config::Config;
use session_application::{Ports, SessionService, SessionStore, Settings};
use session_crypto::{OsRandomness, Seal, Sha256Digests, SystemClock};
use session_domain::{Life, Seconds};
use session_http::App;
use session_upstream::{HttpIssuer, HttpRelay, IssuerConfig};
use std::fmt;
use std::sync::Arc;
use std::time::Duration;

/// The client's secret at the issuer.
const CLIENT_SECRET_VAR: &str = "SESSION_SERVER_CLIENT_SECRET";
/// The key that seals refresh tokens: 32 bytes as base64url.
const SEAL_KEY_VAR: &str = "SESSION_SERVER_SEAL_KEY";

/// The two secrets.
pub(crate) struct Secrets {
    client_secret: String,
    seal: Seal,
}

/// A secret is missing or cannot be used; its value is never part of the message.
#[derive(Debug)]
pub(crate) enum SecretError {
    Missing(&'static str),
    BadKey,
}

impl fmt::Display for SecretError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Missing(name) => write!(f, "{name} is not set"),
            Self::BadKey => write!(f, "{SEAL_KEY_VAR} is not 32 bytes as base64url"),
        }
    }
}

impl std::error::Error for SecretError {}

impl Secrets {
    /// The secrets from `env`.
    pub(crate) fn read(env: impl Fn(&str) -> Option<String>) -> Result<Self, SecretError> {
        let client_secret =
            env(CLIENT_SECRET_VAR).ok_or(SecretError::Missing(CLIENT_SECRET_VAR))?;
        let key = env(SEAL_KEY_VAR).ok_or(SecretError::Missing(SEAL_KEY_VAR))?;
        let seal = Seal::from_base64url(&key).map_err(|_bad| SecretError::BadKey)?;
        Ok(Self {
            client_secret,
            seal,
        })
    }
}

/// The service of `config`, with `secrets`, over `store`.
pub(crate) fn app(
    config: &Config,
    secrets: Secrets,
    store: Arc<dyn SessionStore>,
) -> Result<Arc<App>, Box<dyn std::error::Error>> {
    let t = &config.timing;
    let deadline = Duration::from_secs(t.upstream);
    let issuer = HttpIssuer::new(IssuerConfig {
        issuer: config.issuer.clone(),
        client: config.client.clone(),
        secret: secrets.client_secret,
        redirect_uri: format!("{}{}/callback", config.origin, config.path),
        deadline,
        keys_refetch: Duration::from_secs(t.keys_refetch),
    })?;
    let relay = HttpRelay::new(&config.relay, &config.origin, deadline)?;
    let ports = Ports {
        clock: Arc::new(SystemClock),
        random: Arc::new(OsRandomness),
        digests: Arc::new(Sha256Digests),
        sealer: Arc::new(secrets.seal),
        store,
        issuer: Arc::new(issuer),
        relay: Arc::new(relay),
    };
    let settings = Settings {
        issuer: config.issuer.clone(),
        client: config.client.clone(),
        relay: config.relay.clone(),
        flow: Seconds::new(t.flow),
        life: Life {
            idle: Seconds::new(t.idle),
            max: Seconds::new(t.max),
        },
        profile: Seconds::new(t.profile),
    };
    Ok(App::new(
        SessionService::new(ports, settings),
        &config.origin,
    ))
}
