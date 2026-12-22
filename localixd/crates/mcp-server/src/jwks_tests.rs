//! Unit tests of the issuer's keys as held here: young keys are not read again, a set past its age
//! is, so a withdrawn key goes, and a set stands a while when the issuer does not answer. A read
//! begun ends for nobody's hanging up, and those with no keys to go on with wait for the one.

use super::{Ages, JwksCache};
use axum::Router;
use axum::routing::get;
use localixd_contracts::ext::account::Issuer;
use localixd_contracts::wire::base64::encode_url;
use localixd_http::Client;
use serde_json::{Value, json};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::sync::watch;

const HOUR: Duration = Duration::from_secs(3600);

/// A name while which the issuer does not answer yet.
const SLOW: &str = "slow";

/// An issuer on a loopback port that publishes the key named last on the channel, or answers
/// nothing readable while the name is empty; and a cache of its keys standing for `ages`.
async fn issuer(ages: Ages) -> (JwksCache, watch::Sender<&'static str>) {
    let (cache, named, _reads) = counted(ages).await;
    (cache, named)
}

/// [`issuer`], and how many times its keys were asked for.
async fn counted(ages: Ages) -> (JwksCache, watch::Sender<&'static str>, Arc<AtomicUsize>) {
    let reads = Arc::new(AtomicUsize::new(0));
    let asked = Arc::clone(&reads);
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let (named, published) = watch::channel("k1");
    let discovery = json!({ "issuer": url, "jwks_uri": format!("{url}/jwks") });
    let router = Router::new()
        .route(
            "/.well-known/openid-configuration",
            get(move || async move { discovery.to_string() }),
        )
        .route(
            "/jwks",
            get(move || async move {
                asked.fetch_add(1, Ordering::SeqCst);
                let mut published = published;
                let name = *published.wait_for(|name| *name != SLOW).await.unwrap();
                jwks(name).to_string()
            }),
        );
    drop(tokio::spawn(
        async move { axum::serve(listener, router).await },
    ));
    let cache = JwksCache {
        issuer: Issuer::try_from(url).unwrap(),
        http: Client::new(Duration::from_secs(5)),
        ages,
        state: Arc::default(),
    };
    (cache, named, reads)
}

fn jwks(kid: &str) -> Value {
    if kid.is_empty() {
        return Value::Null;
    }
    // An odd 2048-bit modulus and e = 65537: enough for a key that is only named.
    let n = encode_url(&[0xc1; 256]);
    json!({ "keys": [{ "kty": "RSA", "kid": kid, "n": n, "e": "AQAB" }] })
}

/// Whether the keys the cache answers now are `kid` alone; `None` when it answers none.
async fn holds(cache: &JwksCache, kid: &str) -> Option<bool> {
    let keys = cache.keys().await.ok()?;
    Some(keys.len() == 1 && format!("{keys:?}").contains(&format!("{kid:?}")))
}

/// As though the issuer was last asked longer ago than two asks must be apart.
async fn asked_long_ago(cache: &JwksCache) {
    cache.state.lock().await.asked = None;
}

#[tokio::test]
async fn young_keys_stand_and_old_ones_are_read_again() {
    let (fresh, kept) = (HOUR, HOUR);
    let (cache, named) = issuer(Ages { fresh, kept }).await;
    assert_eq!(holds(&cache, "k1").await, Some(true));
    named.send_replace("k2");
    asked_long_ago(&cache).await;
    assert_eq!(holds(&cache, "k1").await, Some(true), "young");

    let fresh = Duration::ZERO;
    let (cache, named) = issuer(Ages { fresh, kept }).await;
    assert_eq!(holds(&cache, "k1").await, Some(true));
    named.send_replace("k2");
    assert_eq!(holds(&cache, "k1").await, Some(true), "asked just now");
    asked_long_ago(&cache).await;
    assert_eq!(holds(&cache, "k2").await, Some(true), "k1 is withdrawn");
}

#[tokio::test]
async fn keys_stand_a_while_when_the_issuer_does_not_answer() {
    let fresh = Duration::ZERO;
    for (kept, stands) in [(HOUR, Some(true)), (Duration::ZERO, None)] {
        let (cache, named) = issuer(Ages { fresh, kept }).await;
        assert!(cache.keys().await.is_ok());
        named.send_replace("");
        asked_long_ago(&cache).await;
        assert_eq!(holds(&cache, "k1").await, stands, "kept for {kept:?}");
    }
}

/// Asks the cache and hangs up while the issuer has not answered yet.
async fn hangs_up(cache: &JwksCache) {
    let waited = tokio::time::timeout(Duration::from_millis(200), cache.keys()).await;
    assert!(waited.is_err(), "the issuer does not answer yet");
}

#[tokio::test]
async fn a_caller_that_hangs_up_leaves_the_keys_to_the_next() {
    let (fresh, kept) = (Duration::ZERO, HOUR);
    let (cache, named) = issuer(Ages { fresh, kept }).await;
    assert_eq!(holds(&cache, "k1").await, Some(true));
    named.send_replace(SLOW);
    asked_long_ago(&cache).await;
    hangs_up(&cache).await;
    named.send_replace("k2");
    // Within the gap, so nobody asks the issuer again: the read begun brings the set.
    let brought = async {
        while holds(&cache, "k2").await != Some(true) {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    };
    let brought = tokio::time::timeout(Duration::from_secs(5), brought).await;
    assert!(brought.is_ok(), "k1 stands though the issuer answered");
}

#[tokio::test]
async fn callers_with_no_keys_wait_for_one_read() {
    let (fresh, kept) = (HOUR, HOUR);
    let (cache, named, reads) = counted(Ages { fresh, kept }).await;
    named.send_replace(SLOW);
    for _ in 0..3 {
        hangs_up(&cache).await;
    }
    named.send_replace("k1");
    assert_eq!(holds(&cache, "k1").await, Some(true));
    assert_eq!(reads.load(Ordering::SeqCst), 1);
}
