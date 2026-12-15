//! The signature check against a signature `ssh-keygen -Y sign` made (a key made for this test
//! alone, whose private half was thrown away), and against ones made here: tampered, by another
//! key, under another namespace.

use ed25519_dalek::SigningKey;

use super::*;
use crate::testing::sign;

/// The public key of the test's signer, as `ssh-keygen` wrote it.
const FIXTURE_KEY: &str =
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINCEMGOAFppFeY0sRinHCiBAPK3OajDsv27798qE4iaS fixture";

/// What it signed, and the signature `ssh-keygen -Y sign -n localix-code-update` wrote.
const FIXTURE_MESSAGE: &[u8] = b"{\"format\":1}\n";
const FIXTURE_SIG: &str = "-----BEGIN SSH SIGNATURE-----
U1NIU0lHAAAAAQAAADMAAAALc3NoLWVkMjU1MTkAAAAg0IQwY4AWmkV5jSxGKccKIEA8rc
5qMOy/bvv3yoTiJpIAAAATbG9jYWxpeC1jb2RlLXVwZGF0ZQAAAAAAAAAGc2hhNTEyAAAA
UwAAAAtzc2gtZWQyNTUxOQAAAEBVsWtIxfx1itPyzJ4fz96LGqLabhMi6cUOreYTra9oCf
F1+3w7+a3AJjfddGdsAL41LpbyYnw/Njct6Zugmt8K
-----END SSH SIGNATURE-----
";

fn trusted() -> [u8; 32] {
    public_key(FIXTURE_KEY).unwrap_or([0; 32])
}

#[test]
fn a_signature_ssh_keygen_made_is_taken() {
    assert_eq!(
        verify(FIXTURE_MESSAGE, FIXTURE_SIG, &trusted(), NAMESPACE),
        Ok(())
    );
}

#[test]
fn a_tampered_message_is_refused() {
    let refused = verify(b"{\"format\":2}\n", FIXTURE_SIG, &trusted(), NAMESPACE);
    assert_eq!(
        refused,
        Err("the manifest's signature does not match it".to_owned())
    );
}

#[test]
fn a_signature_by_another_key_is_refused_even_when_it_is_whole() {
    let other = SigningKey::from_bytes(&[7; 32]);
    let sig = sign(&other, FIXTURE_MESSAGE, NAMESPACE);
    let other_key = other.verifying_key().to_bytes();
    assert_eq!(verify(FIXTURE_MESSAGE, &sig, &other_key, NAMESPACE), Ok(()));
    let refused = verify(FIXTURE_MESSAGE, &sig, &trusted(), NAMESPACE);
    assert!(refused.is_err_and(|why| why.contains("another key")));
}

#[test]
fn a_signature_for_another_namespace_is_refused() {
    let key = SigningKey::from_bytes(&[9; 32]);
    let sig = sign(&key, FIXTURE_MESSAGE, "localixd-release");
    let refused = verify(
        FIXTURE_MESSAGE,
        &sig,
        &key.verifying_key().to_bytes(),
        NAMESPACE,
    );
    assert!(refused.is_err_and(|why| why.contains("another purpose")));
}

#[test]
fn a_garbled_signature_or_key_is_refused_without_a_panic() {
    assert!(verify(FIXTURE_MESSAGE, "nonsense", &trusted(), NAMESPACE).is_err());
    let cut = FIXTURE_SIG.replace("F1+3w7+a3AJjfddGdsAL41LpbyYnw/Njct6Zugmt8K\n", "");
    assert!(verify(FIXTURE_MESSAGE, &cut, &trusted(), NAMESPACE).is_err());
    let flipped = FIXTURE_SIG.replace("VsWtIxfx", "VsWtIxfy");
    assert!(verify(FIXTURE_MESSAGE, &flipped, &trusted(), NAMESPACE).is_err());
    assert!(public_key("ssh-rsa AAAA").is_err());
    assert!(public_key("ssh-ed25519 !!!").is_err());
    assert!(public_key("").is_err());
}
