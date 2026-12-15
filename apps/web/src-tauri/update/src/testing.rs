//! What tests sign manifests with, here and in the crates that take this one (the `signing`
//! feature, a dev-dependency's alone): a key made of fixed bytes, its public line as `ssh-keygen`
//! writes one, an OpenSSH signature laid out as `ssh-keygen -Y sign` lays it out, and a manifest
//! as a release writes it. Never in a build of the app.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use ed25519_dalek::SigningKey;
use sha2::{Digest, Sha512};

use crate::sshsig::{ED25519, MAGIC, put};

/// A manifest as a release writes it, with an app for Android and one for Apple silicon Macs.
pub const SAMPLE: &str = r#"{
  "format": 2,
  "serial": 1733400000,
  "apps": {
    "android": {
      "version": "0.2.0",
      "code": 2000,
      "url": "https://dl.localix.ai/localix-code/android/0.2.0/localix-code-0.2.0.apk",
      "size": 31000000,
      "sha256": "1111111111111111111111111111111111111111111111111111111111111111",
      "min": "0.1.0"
    },
    "darwin-aarch64": {
      "version": "0.2.0",
      "url": "https://dl.localix.ai/localix-code/macos/0.2.0/localix-code-0.2.0-darwin-aarch64.zip",
      "size": 42000000,
      "sha256": "3333333333333333333333333333333333333333333333333333333333333333"
    }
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

/// A test's signing key, made of `seed` repeated.
pub fn key(seed: u8) -> SigningKey {
    SigningKey::from_bytes(&[seed; 32])
}

/// `key`'s public half as `ssh-keygen` writes a public key.
pub fn key_line(key: &SigningKey) -> String {
    let mut blob = Vec::new();
    put(&mut blob, ED25519);
    put(&mut blob, key.verifying_key().as_bytes());
    format!("ssh-ed25519 {} release", STANDARD.encode(blob))
}

/// An SSH signature made by `key` of `message` under `namespace`, as `ssh-keygen` lays it out.
pub fn sign(key: &SigningKey, message: &[u8], namespace: &str) -> String {
    let mut public = Vec::new();
    put(&mut public, ED25519);
    put(&mut public, key.verifying_key().as_bytes());
    let mut data = MAGIC.to_vec();
    put(&mut data, namespace.as_bytes());
    put(&mut data, b"");
    put(&mut data, b"sha512");
    put(&mut data, &Sha512::digest(message));
    let mut sig = Vec::new();
    put(&mut sig, ED25519);
    put(
        &mut sig,
        &ed25519_dalek::Signer::sign(key, &data).to_bytes(),
    );
    let mut blob = MAGIC.to_vec();
    blob.extend_from_slice(&1u32.to_be_bytes());
    put(&mut blob, &public);
    put(&mut blob, namespace.as_bytes());
    put(&mut blob, b"");
    put(&mut blob, b"sha512");
    put(&mut blob, &sig);
    format!(
        "-----BEGIN SSH SIGNATURE-----\n{}\n-----END SSH SIGNATURE-----\n",
        STANDARD.encode(blob)
    )
}
