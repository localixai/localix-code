//! The release's signature, checked in Rust: an OpenSSH signature (`ssh-keygen -Y sign`, the form
//! localixd's `SHA256SUMS.sig` takes) made by an Ed25519 key under a namespace of the app's own,
//! over the exact bytes of the manifest.
//!
//! The armoured text holds one blob: `SSHSIG`, version 1, the signer's public key, the namespace,
//! a reserved string, the hash's name (`sha512` or `sha256`) and the signature. What the key
//! signed is `SSHSIG`, the namespace, the reserved string, the hash's name and the message's
//! hash, each string led by its length. The signature is taken only when the key in it is the
//! one trusted, the namespace is the app's, and Ed25519 verifies it strictly.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use ed25519_dalek::{Signature, VerifyingKey};
use sha2::{Digest, Sha256, Sha512};

/// The namespace a release's manifest is signed under (`ssh-keygen -Y sign -n`).
pub const NAMESPACE: &str = "localix-code-update";

const MAGIC: &[u8] = b"SSHSIG";
const ED25519: &[u8] = b"ssh-ed25519";

/// Reads one length-led string off the front of `bytes`.
fn string<'a>(bytes: &mut &'a [u8]) -> Result<&'a [u8], String> {
    let (len, rest) = bytes
        .split_first_chunk::<4>()
        .ok_or("the signature is cut short")?;
    let len = u32::from_be_bytes(*len) as usize;
    if rest.len() < len {
        return Err("the signature is cut short".to_owned());
    }
    let (value, rest) = rest.split_at(len);
    *bytes = rest;
    Ok(value)
}

fn put(out: &mut Vec<u8>, value: &[u8]) {
    let len = u32::try_from(value.len()).unwrap_or(u32::MAX);
    out.extend_from_slice(&len.to_be_bytes());
    out.extend_from_slice(value);
}

/// The 32 bytes of an Ed25519 key in SSH's wire form (`string "ssh-ed25519"`, `string key`).
fn key_of(mut blob: &[u8]) -> Result<[u8; 32], String> {
    if string(&mut blob)? != ED25519 {
        return Err("the key is not an Ed25519 key".to_owned());
    }
    let key = string(&mut blob)?;
    <[u8; 32]>::try_from(key).map_err(|_| "the key is not 32 bytes".to_owned())
}

/// Reads a public key as `ssh-keygen` writes it (`ssh-ed25519 AAAA… comment`).
pub fn public_key(line: &str) -> Result<[u8; 32], String> {
    let mut words = line.split_whitespace();
    if words.next() != Some("ssh-ed25519") {
        return Err("the release key is not an ssh-ed25519 key".to_owned());
    }
    let blob = STANDARD
        .decode(words.next().ok_or("the release key has no body")?)
        .map_err(|_| "the release key does not read".to_owned())?;
    key_of(&blob)
}

/// The blob inside the armour.
fn unarmour(text: &str) -> Result<Vec<u8>, String> {
    let body: String = text
        .trim()
        .strip_prefix("-----BEGIN SSH SIGNATURE-----")
        .and_then(|rest| rest.strip_suffix("-----END SSH SIGNATURE-----"))
        .ok_or("the signature is not an SSH signature")?
        .split_whitespace()
        .collect();
    STANDARD
        .decode(body)
        .map_err(|_| "the signature does not read".to_owned())
}

/// Checks that `armoured` is `trusted`'s signature of `message` under `namespace`.
pub fn verify(
    message: &[u8],
    armoured: &str,
    trusted: &[u8; 32],
    namespace: &str,
) -> Result<(), String> {
    let blob = unarmour(armoured)?;
    let mut rest = blob
        .strip_prefix(MAGIC)
        .ok_or("the signature is not an SSH signature")?;
    let (version, after) = rest
        .split_first_chunk::<4>()
        .ok_or("the signature is cut short")?;
    if u32::from_be_bytes(*version) != 1 {
        return Err("the signature's version is not 1".to_owned());
    }
    rest = after;
    let signer = key_of(string(&mut rest)?)?;
    let space = string(&mut rest)?;
    let reserved = string(&mut rest)?;
    let hash = string(&mut rest)?;
    let mut sig = string(&mut rest)?;
    if signer != *trusted {
        return Err("the manifest was signed by another key than the release key".to_owned());
    }
    if space != namespace.as_bytes() {
        return Err("the signature is for another purpose than the app's updates".to_owned());
    }
    let digest: Vec<u8> = match hash {
        b"sha512" => Sha512::digest(message).to_vec(),
        b"sha256" => Sha256::digest(message).to_vec(),
        _ => return Err("the signature names a hash it may not use".to_owned()),
    };
    if string(&mut sig)? != ED25519 {
        return Err("the signature is not an Ed25519 signature".to_owned());
    }
    let sig = <[u8; 64]>::try_from(string(&mut sig)?)
        .map_err(|_| "the signature is not 64 bytes".to_owned())?;
    let mut signed = MAGIC.to_vec();
    put(&mut signed, space);
    put(&mut signed, reserved);
    put(&mut signed, hash);
    put(&mut signed, &digest);
    let key = VerifyingKey::from_bytes(trusted).map_err(|_| "the release key is not valid")?;
    key.verify_strict(&signed, &Signature::from_bytes(&sig))
        .map_err(|_| "the manifest's signature does not match it".to_owned())
}

#[cfg(test)]
/// An SSH signature made by `key`, as `ssh-keygen` lays it out: the tests sign with it.
pub(crate) fn sign(key: &ed25519_dalek::SigningKey, message: &[u8], namespace: &str) -> String {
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

#[cfg(test)]
#[path = "sshsig_tests.rs"]
mod tests;
