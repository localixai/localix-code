//! Cached OIDC JWKS fetcher (with rate-limited refresh on unknown `kid`) and bounded DPoP
//! replay guard (S6, P2: locks are never held across `.await`).

use std::collections::{BTreeMap, VecDeque};
use std::time::{Duration, Instant};

use localixd_contracts::ext::account::Issuer;
use localixd_http::Client;
use serde::Deserialize;
use tokio::sync::Mutex;

use crate::token::{DPOP_WINDOW_SECS, IssuerKey, ProvedDpop};

/// Maximum bytes read from OIDC discovery or JWKS documents (S6).
const MAX_DOC_BYTES: u64 = 256 * 1024;
/// Minimum delay between forced JWKS refreshes on unknown `kid`.
const REFRESH_COOLDOWN: Duration = Duration::from_secs(30);
/// Maximum remembered DPoP proof ids across the replay window (S6).
const MAX_REPLAY_SEEN: usize = 8_192;

#[derive(Deserialize)]
struct Discovery {
    issuer: String,
    jwks_uri: String,
}

#[derive(Deserialize)]
struct JwksDoc {
    keys: Vec<JwkEntry>,
}

#[derive(Deserialize)]
struct JwkEntry {
    kty: String,
    kid: Option<String>,
    n: Option<String>,
    e: Option<String>,
}

#[derive(Default)]
struct JwksState {
    keys: Vec<IssuerKey>,
    fetched_at: Option<Instant>,
}

/// Fetches and caches RSA signing keys from `{issuer}/.well-known/openid-configuration`.
pub(crate) struct JwksCache {
    issuer: Issuer,
    http: Client,
    state: Mutex<JwksState>,
}

impl JwksCache {
    pub(crate) fn new(issuer: Issuer, http: Client) -> Self {
        Self {
            issuer,
            http,
            state: Mutex::new(JwksState::default()),
        }
    }

    pub(crate) fn issuer(&self) -> &str {
        self.issuer.as_str()
    }

    /// Returns cached signing keys, fetching from the issuer on first use.
    pub(crate) async fn keys(&self) -> Result<Vec<IssuerKey>, String> {
        {
            let guard = self.state.lock().await;
            if !guard.keys.is_empty() {
                return Ok(guard.keys.clone());
            }
        }
        self.fetch_and_store().await
    }

    /// Refreshes the signing keys once per [`REFRESH_COOLDOWN`], returning the latest set.
    pub(crate) async fn refreshed(&self) -> Vec<IssuerKey> {
        let should_fetch = {
            let guard = self.state.lock().await;
            guard
                .fetched_at
                .is_none_or(|when| when.elapsed() >= REFRESH_COOLDOWN)
        };
        if should_fetch && let Ok(keys) = self.fetch_and_store().await {
            return keys;
        }
        self.state.lock().await.keys.clone()
    }

    async fn fetch_and_store(&self) -> Result<Vec<IssuerKey>, String> {
        let discovery_url = format!("{}/.well-known/openid-configuration", self.issuer.as_str());
        let doc_bytes = self
            .http
            .get(&discovery_url, MAX_DOC_BYTES)
            .await
            .map_err(|error| format!("oidc discovery: {error}"))?;
        let discovery: Discovery = serde_json::from_slice(&doc_bytes)
            .map_err(|error| format!("oidc discovery json: {error}"))?;
        if discovery.issuer != self.issuer.as_str() {
            return Err("oidc discovery issuer mismatch".to_owned());
        }
        let jwks_bytes = self
            .http
            .get(&discovery.jwks_uri, MAX_DOC_BYTES)
            .await
            .map_err(|error| format!("jwks fetch: {error}"))?;
        let jwks: JwksDoc =
            serde_json::from_slice(&jwks_bytes).map_err(|error| format!("jwks json: {error}"))?;
        let parsed: Vec<IssuerKey> = jwks
            .keys
            .into_iter()
            .filter(|entry| entry.kty == "RSA")
            .filter_map(|entry| IssuerKey::from_jwk(&entry.kid?, &entry.n?, &entry.e?))
            .collect();
        if parsed.is_empty() {
            return Err("issuer published no usable RSA keys".to_owned());
        }
        let mut guard = self.state.lock().await;
        guard.keys.clone_from(&parsed);
        guard.fetched_at = Some(Instant::now());
        Ok(parsed)
    }
}

/// Bounded replay cache for Ed25519 DPoP `(jkt, jti)` pairs over the proof window.
pub(crate) struct ReplayCache {
    inner: Mutex<ReplayState>,
}

#[derive(Default)]
struct ReplayState {
    seen: BTreeMap<(String, String), u64>,
    order: VecDeque<(u64, String, String)>,
}

impl ReplayCache {
    pub(crate) fn new() -> Self {
        Self {
            inner: Mutex::new(ReplayState::default()),
        }
    }

    /// Returns `true` if this proof has not been seen yet and records it; `false` on replay.
    pub(crate) async fn first_time(&self, proved: &ProvedDpop, now: u64) -> bool {
        let cutoff = now.saturating_sub(DPOP_WINDOW_SECS.saturating_mul(2));
        let mut guard = self.inner.lock().await;
        while let Some((iat, _, _)) = guard.order.front() {
            if *iat >= cutoff && guard.seen.len() < MAX_REPLAY_SEEN {
                break;
            }
            if let Some((_, jkt, jti)) = guard.order.pop_front() {
                let _removed = guard.seen.remove(&(jkt, jti));
            }
        }
        let key = (proved.jkt.clone(), proved.jti.clone());
        if guard.seen.contains_key(&key) {
            return false;
        }
        guard.seen.insert(key, proved.iat);
        guard
            .order
            .push_back((proved.iat, proved.jkt.clone(), proved.jti.clone()));
        true
    }
}
