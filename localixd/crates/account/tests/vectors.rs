//! Vectors (V4) for what of the sign-in is a format: PKCE's challenge as RFC 7636 appendix B
//! gives it, the seed's expansion into an attempt's secrets (ours: a change breaks every
//! recorded trace; the values are SHA-256 over `localixd account <label>\0<seed>` computed
//! apart from the crate), `account.json` as the daemon writes and reads it, and the UserInfo
//! answer as it is read.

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
  "version": 1,
  "issuer": "https://platform.localix.ai",
  "subject": "person-1",
  "email": "person@example.com",
  "refreshToken": "refresh-2"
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
    let older = FILE.replace("\"version\": 1", "\"version\": 2");
    assert_eq!(
        Stored::from_bytes(older.as_bytes()).unwrap_err(),
        "version 2 is not 1"
    );
    let unknown = FILE.replace("\"subject\"", "\"extra\": 1, \"subject\"");
    assert!(Stored::from_bytes(unknown.as_bytes()).is_err());
}

/// The file of an account whose profile was read at UserInfo: every key, in the order written.
const FULL: &str = r#"{
  "version": 1,
  "issuer": "https://platform.localix.ai",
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
        FILE.replace("\"version\": 1", "\"version\": \"refresh-2\""),
        FILE.replace("\"subject\": \"person-1\"", "\"subject\": [\"refresh-2\"]"),
        FILE.replace("\"refresh-2\"\n}", "\"refresh-2"),
    ] {
        let said = Stored::from_bytes(broken.as_bytes()).unwrap_err();
        assert!(!said.contains("refresh-2"), "{said}");
        assert!(said.contains("line "), "{said}");
    }
}
