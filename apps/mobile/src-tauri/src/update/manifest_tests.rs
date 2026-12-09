//! The manifest taken only whole: signed by the release key, of the app's format, every download
//! whole, never older than the one held.

use base64::Engine as _;
use ed25519_dalek::SigningKey;

use super::*;
use crate::update::sshsig::sign;

/// A manifest as a release writes it.
pub(crate) const SAMPLE: &str = r#"{
  "format": 1,
  "serial": 1733400000,
  "app": {
    "version": "0.2.0",
    "code": 2000,
    "url": "https://dl.localix.ai/localix-code/android/0.2.0/localix-code-0.2.0.apk",
    "size": 31000000,
    "sha256": "1111111111111111111111111111111111111111111111111111111111111111",
    "min": "0.1.0"
  },
  "ubuntu": {
    "version": "24.04.5",
    "url": "https://cdimage.ubuntu.com/ubuntu-base/releases/24.04.5/release/ubuntu-base-24.04.5-base-arm64.tar.gz",
    "sha256": "a91d5a93010193712d346d761372b7c9db6dfcf093893161c64ca107f05914f2",
    "size": 29936675
  },
  "node": {
    "version": "26.14.0",
    "url": "https://nodejs.org/dist/v26.14.0/node-v26.14.0-linux-arm64.tar.gz",
    "sha256": "206121672327663b8b41d73a3a72bd412f4e5d336aad55cbdb3abe4af06787c7",
    "size": 63136600
  },
  "localixd": {
    "version": "0.8.0",
    "url": "https://dl.localix.ai/localixd/0.8.0/localixd-0.8.0-linux-arm64.gz",
    "sha256": "2222222222222222222222222222222222222222222222222222222222222222",
    "size": 6900000,
    "min": "0.8.0"
  },
  "system": { "version": "2", "min": "1" },
  "agents": { "claude": { "version": "2.1.30" }, "future-agent": { "version": "1.0.0" } }
}"#;

fn key() -> SigningKey {
    SigningKey::from_bytes(&[3; 32])
}

/// The key as `ssh-keygen` writes a public key.
fn key_line(key: &SigningKey) -> String {
    let mut blob = Vec::new();
    for part in [b"ssh-ed25519".as_slice(), key.verifying_key().as_bytes()] {
        blob.extend_from_slice(&u32::try_from(part.len()).unwrap_or(0).to_be_bytes());
        blob.extend_from_slice(part);
    }
    format!(
        "ssh-ed25519 {} release",
        base64::engine::general_purpose::STANDARD.encode(blob)
    )
}

fn decoded(text: &str, held: Option<u64>) -> Result<Manifest, String> {
    let sig = sign(&key(), text.as_bytes(), NAMESPACE);
    decode(text.as_bytes(), &sig, &key_line(&key()), false, held)
}

#[test]
fn a_signed_whole_manifest_is_read_with_its_layers_and_mins() -> Result<(), String> {
    let manifest = decoded(SAMPLE, None)?;
    assert_eq!(manifest.app.code, 2000);
    assert_eq!(manifest.localixd.min.as_deref(), Some("0.8.0"));
    assert_eq!(
        manifest.pins().localixd.file(),
        "localixd-0.8.0-linux-arm64.gz"
    );
    assert_eq!(manifest.pins().system, "2");
    assert_eq!(manifest.agents["claude"].version, "2.1.30");
    assert!(
        manifest.agents.contains_key("future-agent"),
        "an agent it does not know is kept"
    );
    Ok(())
}

#[test]
fn a_manifest_signed_by_another_key_or_tampered_is_refused() {
    let other = SigningKey::from_bytes(&[4; 32]);
    let sig = sign(&other, SAMPLE.as_bytes(), NAMESPACE);
    assert!(decode(SAMPLE.as_bytes(), &sig, &key_line(&key()), false, None).is_err());
    let sig = sign(&key(), SAMPLE.as_bytes(), NAMESPACE);
    let tampered = SAMPLE.replace("0.8.0-linux", "0.8.1-linux");
    let refused = decode(tampered.as_bytes(), &sig, &key_line(&key()), false, None);
    assert_eq!(
        refused,
        Err("the manifest's signature does not match it".to_owned())
    );
}

#[test]
fn a_build_without_a_release_key_takes_nothing() {
    let sig = sign(&key(), SAMPLE.as_bytes(), NAMESPACE);
    let refused = decode(SAMPLE.as_bytes(), &sig, "", false, None);
    assert!(refused.is_err_and(|why| why.contains("no release key")));
}

#[test]
fn an_older_manifest_than_the_one_held_is_refused() {
    assert!(decoded(SAMPLE, Some(1_733_400_000)).is_ok());
    let refused = decoded(SAMPLE, Some(1_733_400_001));
    assert!(refused.is_err_and(|why| why.contains("older")));
}

#[test]
fn a_signed_manifest_that_is_not_whole_is_still_refused() {
    for (from, to, says) in [
        (r#""format": 1"#, r#""format": 2"#, "format 2"),
        (
            "https://dl.localix.ai/localixd/0.8.0/",
            "http://dl.localix.ai/localixd/0.8.0/",
            "https",
        ),
        ("2222222222222222", "22", "SHA-256"),
        (r#""min": "0.8.0""#, r#""min": "soon""#, "soon"),
        (r#""size": 31000000"#, r#""size": 0"#, "size"),
    ] {
        let text = SAMPLE.replacen(from, to, 1);
        assert_ne!(text, SAMPLE, "{from} is in the sample");
        let refused = decoded(&text, None);
        assert!(
            refused.as_ref().is_err_and(|why| why.contains(says)),
            "{from} -> {to}: {refused:?}"
        );
    }
}

#[test]
fn a_test_build_may_take_plain_http() {
    let text = SAMPLE.replace("https://", "http://");
    let sig = sign(&key(), text.as_bytes(), NAMESPACE);
    assert!(decode(text.as_bytes(), &sig, &key_line(&key()), true, None).is_ok());
}
