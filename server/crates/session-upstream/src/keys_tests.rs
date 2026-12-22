//! Unit tests of the issuer's JWKS cache: `use`/`alg` filtering and non-blocking active-key
//! reads while an unknown-`kid` refresh is in flight; a set past its age is read again, and stands
//! a while when the issuer does not answer.

use super::{Ages, Keys, read_jwks};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde_json::json;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Notify;

const HOUR: Duration = Duration::from_secs(3600);
/// A fetch may follow another at once; the keys are young for an hour.
const AT_ONCE: Ages = Ages {
    refetch: Duration::ZERO,
    fresh: HOUR,
    kept: HOUR,
};

fn sample_rsa_jwk(kid: &str, use_val: Option<&str>, alg: Option<&str>) -> serde_json::Value {
    // 256-byte modulus (odd, > 1) and e = 65537: valid RSA public key parameters for parsing.
    let mut n_bytes = vec![0x81u8; 256];
    n_bytes[0] = 0xc1;
    let n = URL_SAFE_NO_PAD.encode(&n_bytes);
    let e = URL_SAFE_NO_PAD.encode([1u8, 0, 1]);
    let mut obj = json!({"kty": "RSA", "kid": kid, "n": n, "e": e});
    if let Some(u) = use_val {
        obj["use"] = json!(u);
    }
    if let Some(a) = alg {
        obj["alg"] = json!(a);
    }
    obj
}

#[test]
fn read_jwks_filters_by_use_and_alg() {
    let body = json!({
        "keys": [
            sample_rsa_jwk("ok-plain", None, None),
            sample_rsa_jwk("ok-sig-rs256", Some("sig"), Some("RS256")),
            sample_rsa_jwk("skip-enc", Some("enc"), Some("RS256")),
            sample_rsa_jwk("skip-ps256", Some("sig"), Some("PS256")),
            {"kty": "EC", "kid": "skip-ec"}
        ]
    });
    let keys = read_jwks(&serde_json::to_vec(&body).unwrap()).unwrap();
    let kids: Vec<&str> = keys.iter().map(|(k, _)| k.as_str()).collect();
    assert_eq!(kids, ["ok-plain", "ok-sig-rs256"]);
}

#[tokio::test]
async fn active_key_reads_do_not_block_during_jwks_refresh() {
    let body = json!({"keys": [sample_rsa_jwk("k1", Some("sig"), Some("RS256"))]});
    let initial = read_jwks(&serde_json::to_vec(&body).unwrap()).unwrap();
    let keys = Arc::new(Keys::default());
    let first = keys.key("k1", AT_ONCE, || async { Some(initial) }).await;
    assert!(first.is_some());

    // Start a slow refresh for an unknown kid that blocks on `release`.
    let started = Arc::new(Notify::new());
    let release = Arc::new(Notify::new());
    let slow = tokio::spawn({
        let keys = Arc::clone(&keys);
        let started = Arc::clone(&started);
        let release = Arc::clone(&release);
        async move {
            keys.key("unknown", AT_ONCE, || async move {
                started.notify_one();
                release.notified().await;
                None
            })
            .await
        }
    });
    started.notified().await;

    // Reading active key "k1" must succeed immediately without waiting for `slow`.
    let active = tokio::time::timeout(
        Duration::from_millis(200),
        keys.key("k1", AT_ONCE, || async { None }),
    )
    .await
    .expect("active key read blocked on in-flight JWKS refresh");
    assert!(active.is_some());

    release.notify_one();
    assert!(slow.await.unwrap().is_none());
}

type Read = Option<Vec<(String, super::VerifyingKey<super::Sha256>)>>;

/// The set of the keys `kids`, as the issuer answers it.
fn set(kids: &[&str]) -> Read {
    let keys: Vec<_> = kids.iter().map(|k| sample_rsa_jwk(k, None, None)).collect();
    read_jwks(&serde_json::to_vec(&json!({ "keys": keys })).unwrap())
}

#[tokio::test]
async fn a_withdrawn_key_is_not_taken_once_the_set_is_past_its_age() {
    let keys = Keys::default();
    let old = Ages {
        fresh: Duration::ZERO,
        ..AT_ONCE
    };
    let read = |answer: Read| async { answer };
    assert!(
        keys.key("k1", AT_ONCE, || read(set(&["k1"])))
            .await
            .is_some()
    );
    assert!(
        keys.key("k1", AT_ONCE, || read(set(&["k2"])))
            .await
            .is_some()
    );
    // Not read again within the gap, whatever its age.
    let gap = Ages {
        refetch: HOUR,
        ..old
    };
    assert!(keys.key("k1", gap, || read(set(&["k2"]))).await.is_some());
    assert!(keys.key("k1", old, || read(set(&["k2"]))).await.is_none());
    assert!(keys.key("k2", old, || read(set(&["k2"]))).await.is_some());
}

#[tokio::test]
async fn a_set_stands_while_the_issuer_does_not_answer_and_no_longer_than_kept() {
    let keys = Keys::default();
    let old = Ages {
        fresh: Duration::ZERO,
        ..AT_ONCE
    };
    assert!(
        keys.key("k1", old, || async { set(&["k1"]) })
            .await
            .is_some()
    );
    assert!(keys.key("k1", old, || async { None }).await.is_some());
    let over = Ages {
        kept: Duration::ZERO,
        ..old
    };
    assert!(keys.key("k1", over, || async { None }).await.is_none());
}
