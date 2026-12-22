//! The issuer's signing keys as the service holds them: fetched from its `jwks_uri` on first need,
//! and again on a `kid` not held or once the set is past its age, at most once per `refetch` gap,
//! so a flood of tokens naming unknown keys makes one fetch, not one each. A key the issuer
//! withdrew is thus refused soon after. Reads of a key of a fresh set take a shared lock and never
//! block on an in-flight JWKS refresh.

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

/// How long the keys stand.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Ages {
    /// The least time between two fetches.
    pub(crate) refetch: Duration,
    /// Past this since they were last read, they are read again before a key is taken.
    pub(crate) fresh: Duration,
    /// How long they are taken while the issuer does not answer.
    pub(crate) kept: Duration,
}

impl Ages {
    /// Read again at most every `refetch`; fresh for ten minutes, the age the issuer publishes
    /// them for, and kept for an hour,
    /// past the life of any token it made before.
    pub(crate) const fn new(refetch: Duration) -> Self {
        Self {
            refetch,
            fresh: Duration::from_secs(600),
            kept: Duration::from_secs(3600),
        }
    }
}

#[derive(Default)]
struct Held {
    keys: Vec<(String, VerifyingKey<Sha256>)>,
    /// When the issuer was last asked.
    asked: Option<Instant>,
    /// When it last answered with `keys`.
    read: Option<Instant>,
}

impl Held {
    /// The key `kid`, when the set was read less than `age` ago.
    fn key(&self, kid: &str, age: Duration) -> Option<VerifyingKey<Sha256>> {
        self.read.filter(|at| at.elapsed() < age)?;
        let found = self.keys.iter().find(|(k, _)| k == kid);
        found.map(|(_, key)| key.clone())
    }
}

/// The keys held (read concurrently) and a separate single-flight lock for refreshes.
#[derive(Default)]
pub(crate) struct Keys {
    held: RwLock<Held>,
    fetch_lock: Mutex<()>,
}

impl Keys {
    /// The key `kid`, fetching the set by `fetch` when no fresh set holds it and the last fetch is
    /// at least `ages.refetch` ago (or there was none). Without an answer the set held stands
    /// until `ages.kept`. Readers of a fresh key never block on a refresh.
    pub(crate) async fn key<F, Fut>(
        &self,
        kid: &str,
        ages: Ages,
        fetch: F,
    ) -> Option<VerifyingKey<Sha256>>
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = Option<Vec<(String, VerifyingKey<Sha256>)>>>,
    {
        if let Some(answer) = self.cached(kid, ages).await {
            return answer;
        }
        let _fetching = self.fetch_lock.lock().await;
        if let Some(answer) = self.cached(kid, ages).await {
            return answer;
        }
        let fetched = fetch().await;
        let mut held = self.held.write().await;
        held.asked = Some(now());
        if let Some(keys) = fetched {
            held.keys = keys;
            held.read = held.asked;
        }
        held.key(kid, ages.kept)
    }

    /// `Some(Some(key))` when a fresh set holds it; within the `refetch` gap what the set held
    /// says, fresh or not; `None` when a fetch may run.
    async fn cached(&self, kid: &str, ages: Ages) -> Option<Option<VerifyingKey<Sha256>>> {
        let held = self.held.read().await;
        if let Some(key) = held.key(kid, ages.fresh) {
            return Some(Some(key));
        }
        let asked_lately = held.asked.is_some_and(|at| at.elapsed() < ages.refetch);
        asked_lately.then(|| held.key(kid, ages.kept))
    }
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
