//! Cached OIDC JWKS fetcher (with rate-limited refresh on an unknown `kid` and once the keys are
//! past their age) and bounded DPoP replay guard (S6, P2: locks are never held across `.await`).

use std::collections::{BTreeMap, VecDeque};
use std::sync::Arc;
use std::time::{Duration, Instant};

use localixd_contracts::ext::account::Issuer;
use localixd_http::Client;
use serde::Deserialize;
use tokio::sync::{Mutex, watch};

use crate::token::{DPOP_WINDOW_SECS, IssuerKey, ProvedDpop};

/// Maximum bytes read from OIDC discovery or JWKS documents (S6).
const MAX_DOC_BYTES: u64 = 256 * 1024;
/// Minimum delay between JWKS refreshes while keys are held.
const REFRESH_COOLDOWN: Duration = Duration::from_secs(30);
/// How long a set of signing keys stands.
#[derive(Clone, Copy, Debug)]
struct Ages {
    /// Past this since they were read, the keys are read again before a token is judged by them.
    fresh: Duration,
    /// How long they are taken while the issuer does not answer.
    kept: Duration,
}

/// Fresh for ten minutes, the age the issuer publishes its keys for, so a key it withdraws is
/// refused soon after; kept for an hour, past the life of any token it made before.
const AGES: Ages = Ages {
    fresh: Duration::from_secs(600),
    kept: Duration::from_secs(3600),
};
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

/// What came of a read of the issuer's keys; none while it runs.
type Came = Option<Result<Arc<[IssuerKey]>, String>>;

#[derive(Default)]
struct JwksState {
    keys: Arc<[IssuerKey]>,
    /// When the issuer was last asked.
    asked: Option<Instant>,
    /// When it last answered with `keys`.
    read: Option<Instant>,
    /// The read that runs, or the last one: its sender is gone once it ended.
    reading: Option<watch::Receiver<Came>>,
}

impl JwksState {
    /// The keys, when they were read less than `age` ago.
    fn held(&self, age: Duration) -> Option<Arc<[IssuerKey]>> {
        let young = self.read.is_some_and(|when| when.elapsed() < age);
        young.then(|| Arc::clone(&self.keys))
    }

    /// Whether the issuer may be asked again now; when it may, it is counted as asked.
    fn claim(&mut self) -> bool {
        let may = self
            .asked
            .is_none_or(|when| when.elapsed() >= REFRESH_COOLDOWN);
        if may {
            self.asked = Some(Instant::now());
        }
        may
    }
}

/// Fetches and caches RSA signing keys from `{issuer}/.well-known/openid-configuration`.
pub(crate) struct JwksCache {
    issuer: Issuer,
    http: Client,
    ages: Ages,
    state: Arc<Mutex<JwksState>>,
}

impl JwksCache {
    pub(crate) fn new(issuer: Issuer, http: Client) -> Self {
        Self {
            issuer,
            http,
            ages: AGES,
            state: Arc::default(),
        }
    }

    pub(crate) fn issuer(&self) -> &str {
        self.issuer.as_str()
    }

    /// Returns the signing keys held while they are fresh; else as the issuer publishes them now,
    /// or, when it does not answer or was asked just now, those held a while longer.
    pub(crate) async fn keys(&self) -> Result<Arc<[IssuerKey]>, String> {
        let (held, reading) = {
            let mut guard = self.state.lock().await;
            if let Some(fresh) = guard.held(self.ages.fresh) {
                return Ok(fresh);
            }
            let held = guard.held(self.ages.kept);
            // With no keys to go on with, every request waits for what the issuer says.
            if !guard.claim()
                && let Some(held) = held
            {
                return Ok(held);
            }
            (held, self.reading(&mut guard))
        };
        match came(reading).await {
            Ok(keys) => Ok(keys),
            Err(error) => held.ok_or(error),
        }
    }

    /// Refreshes the signing keys once per [`REFRESH_COOLDOWN`], returning the latest set.
    pub(crate) async fn refreshed(&self) -> Arc<[IssuerKey]> {
        let reading = {
            let mut guard = self.state.lock().await;
            guard.claim().then(|| self.reading(&mut guard))
        };
        if let Some(reading) = reading
            && let Ok(keys) = came(reading).await
        {
            return keys;
        }
        let held = self.state.lock().await.held(self.ages.kept);
        held.unwrap_or_default()
    }

    /// The read that runs, or one begun now: on a task of its own, bounded by the client's
    /// deadlines, so a caller that hangs up leaves its keys to the next; one at a time (S6).
    fn reading(&self, state: &mut JwksState) -> watch::Receiver<Came> {
        let runs = |reading: &watch::Receiver<Came>| reading.has_changed().is_ok();
        if let Some(reading) = state.reading.clone().filter(runs) {
            return reading;
        }
        let (told, reading) = watch::channel(None);
        state.reading = Some(reading.clone());
        let (issuer, http, state) = (
            self.issuer.clone(),
            self.http.clone(),
            Arc::clone(&self.state),
        );
        tokio::spawn(async move {
            let came = fetch(&issuer, &http).await;
            if let Ok(keys) = &came {
                let mut state = state.lock().await;
                state.keys = Arc::clone(keys);
                state.read = Some(Instant::now());
            }
            told.send_replace(Some(came));
        });
        reading
    }
}

/// Waits for what comes of `reading`.
async fn came(mut reading: watch::Receiver<Came>) -> Result<Arc<[IssuerKey]>, String> {
    let came = reading.wait_for(Option::is_some).await;
    came.ok()
        .and_then(|came| came.clone())
        .unwrap_or_else(|| Err("the read of the issuer's keys stopped".to_owned()))
}

/// The issuer's signing keys as it publishes them now.
async fn fetch(issuer: &Issuer, http: &Client) -> Result<Arc<[IssuerKey]>, String> {
    let discovery_url = format!("{}/.well-known/openid-configuration", issuer.as_str());
    let doc_bytes = http
        .get(&discovery_url, MAX_DOC_BYTES)
        .await
        .map_err(|error| format!("oidc discovery: {error}"))?;
    let discovery: Discovery = serde_json::from_slice(&doc_bytes)
        .map_err(|error| format!("oidc discovery json: {error}"))?;
    if discovery.issuer != issuer.as_str() {
        return Err("oidc discovery issuer mismatch".to_owned());
    }
    let jwks_bytes = http
        .get(&discovery.jwks_uri, MAX_DOC_BYTES)
        .await
        .map_err(|error| format!("jwks fetch: {error}"))?;
    let jwks: JwksDoc =
        serde_json::from_slice(&jwks_bytes).map_err(|error| format!("jwks json: {error}"))?;
    let parsed: Arc<[IssuerKey]> = (jwks.keys.into_iter())
        .filter(|entry| entry.kty == "RSA")
        .filter_map(|entry| IssuerKey::from_jwk(&entry.kid?, &entry.n?, &entry.e?))
        .collect();
    if parsed.is_empty() {
        return Err("issuer published no usable RSA keys".to_owned());
    }
    Ok(parsed)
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

#[cfg(test)]
#[path = "jwks_tests.rs"]
mod tests;
