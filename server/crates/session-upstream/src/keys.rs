//! The issuer's signing keys as the service holds them: fetched from its `jwks_uri` on first need,
//! and again on a `kid` not held, at most once per `refetch` gap, so a flood of tokens naming
//! unknown keys makes one fetch, not one each. Active-key reads take a shared lock and never block
//! on an in-flight JWKS refresh.

use rsa::pkcs1v15::VerifyingKey;
use rsa::sha2::Sha256;
use serde::Deserialize;
use shared_jws::public_key;
use std::time::{Duration, Instant};
use tokio::sync::{Mutex, RwLock};

#[derive(Deserialize)]
struct Jwks {
    keys: Vec<Jwk>,
}

#[derive(Deserialize)]
struct Jwk {
    kid: Option<String>,
    kty: String,
    #[serde(rename = "use")]
    use_: Option<String>,
    alg: Option<String>,
    n: Option<String>,
    e: Option<String>,
}

/// The RS256 signing RSA keys of a JWKS body, by `kid`.
pub(crate) fn read_jwks(body: &[u8]) -> Option<Vec<(String, VerifyingKey<Sha256>)>> {
    let set: Jwks = serde_json::from_slice(body).ok()?;
    let rsa = set.keys.into_iter().filter(|k| {
        k.kty == "RSA"
            && k.use_.as_deref().is_none_or(|u| u == "sig")
            && k.alg.as_deref().is_none_or(|a| a == "RS256")
    });
    Some(
        rsa.filter_map(|k| Some((k.kid?, public_key(&k.n?, &k.e?)?)))
            .collect(),
    )
}

#[derive(Default)]
struct Held {
    keys: Vec<(String, VerifyingKey<Sha256>)>,
    fetched: Option<Instant>,
}

/// The keys held (read concurrently) and a separate single-flight lock for refreshes.
#[derive(Default)]
pub(crate) struct Keys {
    held: RwLock<Held>,
    fetch_lock: Mutex<()>,
}

impl Keys {
    /// The key `kid`, fetching the set by `fetch` when it is not held and the last fetch is at
    /// least `refetch` ago (or there was none). Active readers never block on a refresh.
    pub(crate) async fn key<F, Fut>(
        &self,
        kid: &str,
        refetch: Duration,
        fetch: F,
    ) -> Option<VerifyingKey<Sha256>>
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = Option<Vec<(String, VerifyingKey<Sha256>)>>>,
    {
        if let Some(answer) = self.cached(kid, refetch).await {
            return answer;
        }
        let _fetching = self.fetch_lock.lock().await;
        if let Some(answer) = self.cached(kid, refetch).await {
            return answer;
        }
        let fetched = fetch().await;
        let mut held = self.held.write().await;
        held.fetched = Some(now());
        if let Some(keys) = fetched {
            held.keys = keys;
        }
        find(&held.keys, kid)
    }

    /// `Some(Some(key))` when held, `Some(None)` when within `refetch` gap, `None` when a fetch
    /// may run.
    async fn cached(&self, kid: &str, refetch: Duration) -> Option<Option<VerifyingKey<Sha256>>> {
        let held = self.held.read().await;
        if let Some(key) = find(&held.keys, kid) {
            return Some(Some(key));
        }
        if held.fetched.is_some_and(|at| at.elapsed() < refetch) {
            return Some(None);
        }
        None
    }
}

fn find(keys: &[(String, VerifyingKey<Sha256>)], kid: &str) -> Option<VerifyingKey<Sha256>> {
    keys.iter()
        .find(|(k, _)| k == kid)
        .map(|(_, key)| key.clone())
}

#[expect(
    clippy::disallowed_methods,
    reason = "the gap between two fetches is the adapter's own monotonic time"
)]
fn now() -> Instant {
    Instant::now()
}

#[cfg(test)]
#[path = "keys_tests.rs"]
mod tests;
