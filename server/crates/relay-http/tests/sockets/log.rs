//! The trust log over HTTP: `GET /v1/log` empty, then in pages after a `seq`; `POST /v1/log`
//! answering `400` with the refusal's label, `409` with the tip a stale entry missed, one `201`
//! of two racing entries, and an enrollment key that adds one device, never two, never late.

use super::book::{device_entry, entry};
use super::harness::{Device, Lab};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use relay_application::Clock as _;
use relay_crypto::SystemClock;
use relay_domain::{Body, EnrollKey, LogField, LogText};
use std::fmt::Write as _;

/// `GET /v1/log?<query>` with `a`'s token.
async fn read(lab: &Lab, query: &str) -> (u16, serde_json::Value) {
    let path = format!("/v1/log{query}");
    lab.call("GET", &path, &lab.token("a"), "").await
}

/// An enrollment key of seed `seed` that expires `after` seconds from now.
fn enroll_key(seed: u8, after: u64) -> (Device, Body) {
    let key = Device::new(seed);
    let body = Body::EnrollKey(EnrollKey {
        key_pub: key.key().verifying_key().to_bytes(),
        expires_at: SystemClock.now().secs() + after,
        label: LogText::new(LogField::Label, "setup").unwrap(),
    });
    (key, body)
}

/// The entry adding `new` to `a`'s log, signed by `key`.
fn added_by(lab: &Lab, key: &Device, new: &Device) -> relay_domain::Entry {
    lab.book("a", |book| {
        let body = Body::AddDevice(device_entry(book.log(), new.key()));
        entry(book.log(), Some(book.last()), key.key(), body)
    })
}

#[tokio::test]
async fn the_log_reads_empty_then_in_pages_after_a_seq() {
    let lab = Lab::start().await;
    assert_eq!(
        read(&lab, "").await,
        (200, serde_json::json!({"seq": 0, "entries": []}))
    );
    lab.trust("a", &Device::new(1)).await;
    let (status, page) = read(&lab, "?after=0").await;
    assert_eq!(status, 200);
    assert_eq!(page["seq"], 1);
    assert_eq!(page["logId"], "61".repeat(16));
    assert_eq!(page["more"], false);
    let first = URL_SAFE_NO_PAD
        .decode(page["entries"][0].as_str().unwrap())
        .unwrap();
    assert_eq!(first, lab.book("a", |book| book.last().bytes().to_vec()));
    assert_eq!(
        read(&lab, "?after=1").await.1["entries"],
        serde_json::json!([])
    );
    let (status, error) = read(&lab, "?after=one").await;
    assert_eq!(
        (status, error),
        (400, serde_json::json!({"error": "malformed"}))
    );
}

#[tokio::test]
async fn a_refused_entry_is_400_with_its_label_and_a_stale_one_409_with_the_tip() {
    let lab = Lab::start().await;
    let founder = Device::new(1);
    lab.trust("a", &founder).await;
    let good = lab.book("a", |book| {
        book.next(Body::AddDevice(device_entry(
            book.log(),
            Device::new(2).key(),
        )))
    });
    let mut forged = good.bytes().to_vec();
    *forged.last_mut().unwrap() ^= 1;
    let stranger = added_by(&lab, &Device::new(9), &Device::new(2));
    let head = lab.book("a", |book| book.last().hash(&relay_crypto::Ed25519Sha256));
    let hex: String = head.iter().fold(String::new(), |mut out, b| {
        write!(out, "{b:02x}").unwrap();
        out
    });
    let refused = [
        (forged, "bad_signature"),
        (stranger.bytes().to_vec(), "unknown_signer"),
        (vec![1, 2, 3], "malformed"),
    ];
    for (bytes, label) in refused {
        let answer = lab.post("a", &bytes).await;
        assert_eq!(
            answer,
            (400, serde_json::json!({ "error": label })),
            "{label}"
        );
    }
    let again = lab.book("a", |book| book.last().clone());
    let stale = lab.append("a", &again).await;
    assert_eq!(stale, (409, serde_json::json!({"seq": 1, "head": hex})));
    let body = r#"{"entry":"not base64!"}"#;
    let (status, _) = lab.call("POST", "/v1/log", &lab.token("a"), body).await;
    assert_eq!(status, 400);
}

#[tokio::test]
async fn of_two_racing_entries_one_is_201_and_the_other_409() {
    let lab = Lab::start().await;
    lab.trust("a", &Device::new(1)).await;
    let [one, two] = [2, 3].map(|seed| {
        lab.book("a", |book| {
            book.next(Body::AddDevice(device_entry(
                book.log(),
                Device::new(seed).key(),
            )))
        })
    });
    let (first, second) = tokio::join!(lab.append("a", &one), lab.append("a", &two));
    let mut statuses = [first.0, second.0];
    statuses.sort_unstable();
    assert_eq!(statuses, [201, 409]);
}

#[tokio::test]
async fn an_enrollment_key_adds_one_device_and_none_after_it_expires() {
    let lab = Lab::start().await;
    lab.trust("a", &Device::new(1)).await;
    let (key, body) = enroll_key(3, 600);
    assert_eq!(lab.append_body("a", body).await.0, 201);
    assert_eq!(
        lab.take("a", added_by(&lab, &key, &Device::new(4))).await.0,
        201
    );
    let twice = lab
        .append("a", &added_by(&lab, &key, &Device::new(5)))
        .await;
    assert_eq!(twice, (400, serde_json::json!({"error": "key_consumed"})));
    let (late, body) = enroll_key(6, 1);
    assert_eq!(lab.append_body("a", body).await.0, 201);
    tokio::time::sleep(std::time::Duration::from_secs(2)).await;
    let expired = lab
        .append("a", &added_by(&lab, &late, &Device::new(7)))
        .await;
    assert_eq!(expired, (400, serde_json::json!({"error": "expired"})));
}
