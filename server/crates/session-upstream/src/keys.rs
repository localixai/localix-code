//! The issuer's signing keys as the service holds them: fetched from its `jwks_uri` on first need,
//! and again on a `kid` not held, at most once per `refetch` gap, so a flood of tokens naming
//! unknown keys makes one fetch, not one each.

use crate::jws::public_key;
use rsa::pkcs1v15::VerifyingKey;
use rsa::sha2::Sha256;
use serde::Deserialize;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

#[derive(Deserialize)]
struct Jwks {
    keys: Vec<Jwk>,
}

#[derive(Deserialize)]
struct Jwk {
    kid: Option<String>,
    kty: String,
    n: Option<String>,
    e: Option<String>,
}

/// The RSA keys of a JWKS body, by `kid`.
pub(crate) fn read_jwks(body: &[u8]) -> Option<Vec<(String, VerifyingKey<Sha256>)>> {
    let set: Jwks = serde_json::from_slice(body).ok()?;
    let rsa = set.keys.into_iter().filter(|k| k.kty == "RSA");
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

/// The keys held, and when they were last fetched.
#[derive(Default)]
pub(crate) struct Keys(Mutex<Held>);

impl Keys {
    /// The key `kid`, fetching the set by `fetch` when it is not held and the last fetch is at
    /// least `refetch` ago (or there was none).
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
        let mut held = self.0.lock().await;
        if let Some(key) = find(&held.keys, kid) {
            return Some(key);
        }
        if held.fetched.is_some_and(|at| at.elapsed() < refetch) {
            return None;
        }
        held.fetched = Some(now());
        if let Some(keys) = fetch().await {
            held.keys = keys;
        }
        find(&held.keys, kid)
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
