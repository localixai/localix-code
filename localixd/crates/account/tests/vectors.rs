//! Vectors (V4) for what of the sign-in is a format: PKCE's challenge as RFC 7636 appendix B
//! gives it, the seed's expansion into an attempt's secrets (ours: a change breaks every
//! recorded trace; the values are SHA-256 over `localixd account <label>\0<seed>` computed
//! apart from the crate), `account.json` as the daemon writes and reads it, and the UserInfo
//! answer as it is read.

use localixd_account::dpop::DpopKey;
use localixd_account::profile::{Profile, userinfo};
use localixd_account::secrets::{Secrets, challenge};
use localixd_account::{Response, Seed, Stored};

#[test]
fn pkce_s256_is_rfc_7636_appendix_b() {
    assert_eq!(
        challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
        "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
    );
}

#[test]
fn a_seed_expands_to_the_same_secrets_every_time() {
    let secrets = Secrets::from_seed(&Seed([7; 32]));
    assert_eq!(secrets.attempt.as_str(), "ae89ae5ff249b1cdc49c0f5830e57349");
    assert_eq!(
        secrets.verifier.expose(),
        "efuidlZ5ywLvW98Q8bxMRStg-3D3Ig_Th6IA7WhW7yk"
    );
    assert_eq!(
        secrets.state.expose(),
        "jSk1qg0lfi96JLnelKpRtT7aqvmMRRgO7T0t5xdqcAY"
    );
    assert_eq!(
        secrets.nonce.expose(),
        "GFagpuZGWwdtS5m5N0pY9fihHGWs6Cw6j2ge9Qu9XdI"
    );
    assert_eq!(
        secrets.verifier.expose().len(),
        43,
        "RFC 7636 section 4.1: 43 to 128"
    );
    assert_eq!(format!("{:?}", secrets.verifier), "Secret(..)");
}

const FILE: &str = r#"{
  "version": 2,
  "issuer": "https://id.localix.ai",
  "subject": "person-1",
  "email": "person@example.com",
  "refreshToken": "refresh-2",
  "dpopKey": "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc"
}
"#;

#[test]
fn account_json_is_written_and_read_as_this() {
    let stored = Stored::from_bytes(FILE.as_bytes()).unwrap();
    assert_eq!(stored.subject, "person-1");
    assert_eq!(stored.name, None);
    assert_eq!(String::from_utf8(stored.to_bytes()).unwrap(), FILE);
    assert!(
        !format!("{stored:?}").contains("refresh-2"),
        "S7: the token never in a log"
    );
    assert!(
        !format!("{stored:?}").contains("BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc"),
        "S7: nor the key"
    );
    let (refresh, key) = stored.grant().unwrap();
    assert_eq!(refresh.expose(), "refresh-2");
    assert_eq!(
        key,
        DpopKey::from_seed([7; 32]),
        "the key is its seed, base64url"
    );
    // A file of the format before the key, whose grant was bound to none: refused, untouched.
    let older = FILE.replace("\"version\": 2", "\"version\": 1");
    assert_eq!(
        Stored::from_bytes(older.as_bytes()).unwrap_err(),
        "version 1 is not 2"
    );
    // A refresh token without its key is no grant: the account then needs a login.
    let keyless = FILE.replace(
        ",\n  \"dpopKey\": \"BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc\"",
        "",
    );
    assert_eq!(
        Stored::from_bytes(keyless.as_bytes()).unwrap().grant(),
        None
    );
    let unknown = FILE.replace("\"subject\"", "\"extra\": 1, \"subject\"");
    assert!(Stored::from_bytes(unknown.as_bytes()).is_err());
}

/// The file of an account whose profile was read at UserInfo: every key, in the order written.
const FULL: &str = r#"{
  "version": 2,
  "issuer": "https://id.localix.ai",
  "subject": "person-1",
  "email": "person@example.com",
  "emailVerified": true,
  "name": "Person One",
  "refreshToken": "refresh-2"
}
"#;

#[test]
fn a_full_account_json_is_written_and_read_as_this() {
    let stored = Stored::from_bytes(FULL.as_bytes()).unwrap();
    assert_eq!(stored.email_verified, Some(true));
    assert_eq!(stored.account().name.as_deref(), Some("Person One"));
    assert_eq!(String::from_utf8(stored.to_bytes()).unwrap(), FULL);
}

fn response(status: u16, body: &str) -> Response {
    Response {
        status,
        body: body.as_bytes().to_vec(),
    }
}

/// OpenID Connect Core 1.0 section 5.3.2: the UserInfo answer, read as this.
#[test]
fn a_userinfo_answer_is_read_as_this() {
    let said = r#"{"sub":"person-1","email":"person@example.com","email_verified":"false","name":"Person One","preferred_username":"person1","picture":"https://pictures.example.com/1.png"}"#;
    let profile = userinfo(&response(200, said)).unwrap();
    assert_eq!(
        profile,
        Profile {
            subject: "person-1".to_owned(),
            email: Some("person@example.com".to_owned()),
            email_verified: Some(false),
            name: Some("Person One".to_owned()),
            login: Some("person1".to_owned()),
            picture: Some("https://pictures.example.com/1.png".to_owned()),
        }
    );
    let bare = userinfo(&response(200, r#"{"sub":"p"}"#)).unwrap();
    assert_eq!(
        (
            bare.email,
            bare.email_verified,
            bare.name,
            bare.login,
            bare.picture
        ),
        (None, None, None, None, None)
    );
    let refused = userinfo(&response(401, r#"{"error":"invalid_token"}"#)).unwrap_err();
    assert_eq!(refused, "the issuer answered 401");
    // Words name the place alone, never a value read there.
    for broken in [
        r#"{"email":"person@example.com"}"#,
        r#"{"sub":["person@example.com"]}"#,
        r#"{"sub":"p","email":"person@example.com"#,
        "person@example.com",
    ] {
        let said = userinfo(&response(200, broken)).unwrap_err();
        assert!(!said.contains("person@"), "{said}");
        assert!(said.contains("line "), "{said}");
    }
}

/// "a file that does not read is said by its place alone, never by a value in it (S7)"
#[test]
fn a_broken_account_json_never_echoes_its_token() {
    for broken in [
        FILE.replace("\"version\": 2", "\"version\": \"refresh-2\""),
        FILE.replace("\"subject\": \"person-1\"", "\"subject\": [\"refresh-2\"]"),
        FILE.replace("\"refresh-2\",", "\"refresh-2"),
    ] {
        let said = Stored::from_bytes(broken.as_bytes()).unwrap_err();
        assert!(!said.contains("refresh-2"), "{said}");
        assert!(said.contains("line "), "{said}");
    }
}

/// The proof's shape (RFC 9449 section 4.2, the Localix Account's contract): header `typ`
/// `dpop+jwt`, `alg` `Ed25519` and the public key alone as a JWK; claims `jti`, `htm`, `htu`
/// without the query or fragment, `iat` and, with a token, `ath` its base64url SHA-256; the key
/// named by its RFC 7638 thumbprint.
#[test]
fn a_proof_is_shaped_as_the_contract_says() {
    use localixd_account::dpop::{DpopKey, htu, token_hash};
    use localixd_contracts::wire::base64::decode_url;
    use serde_json::{Value, json};

    let key = DpopKey::from_seed([7; 32]);
    let proof = key.proof(
        "GET",
        "https://id.example/userinfo?x=1#y",
        1_800_000_000,
        "j-1",
        Some("tok"),
    );
    let parts: Vec<&str> = proof.expose().split('.').collect();
    assert_eq!(parts.len(), 3);
    let read =
        |part: &str| -> Value { serde_json::from_slice(&decode_url(part).unwrap()).unwrap() };
    let x = key.x();
    assert_eq!(
        read(parts[0]),
        json!({ "typ": "dpop+jwt", "alg": "Ed25519", "jwk": { "kty": "OKP", "crv": "Ed25519", "x": x } })
    );
    assert_eq!(
        read(parts[1]),
        json!({ "jti": "j-1", "htm": "GET", "htu": "https://id.example/userinfo", "iat": 1_800_000_000_u64,
                "ath": token_hash("tok") })
    );
    assert_eq!(
        decode_url(parts[2]).unwrap().len(),
        64,
        "an Ed25519 signature"
    );
    assert_eq!(htu("https://id.example/token"), "https://id.example/token");
    // SHA-256 of "tok", base64url, as RFC 9449 section 4.2 asks of `ath`.
    assert_eq!(
        token_hash("tok"),
        "GnZ0607njffhrEOak8P6jjyUV4TU3sn9jjARc4svHWI"
    );
    assert_eq!(key.thumbprint().len(), 43, "a SHA-256, base64url");
    assert!(
        !format!("{key:?}").contains(&DpopKey::from_seed([7; 32]).to_text().expose().to_owned())
    );
}
