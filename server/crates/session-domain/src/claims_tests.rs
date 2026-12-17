//! Unit tests of the claims: an ID token is the issuer's, for this client, with the flow's nonce,
//! unexpired, naming `sub` and `sid`; a logout token is fresh, carries the event and a `jti`, no
//! nonce, and ends by `sid` before `sub`.

use super::{IdClaims, IdRefusal, LogoutClaims, LogoutRefusal, LogoutTarget};
use crate::{Sid, Sub, Timestamp};
use alloc::string::String;
use alloc::vec;

const NOW: Timestamp = Timestamp::from_secs(1000);

#[expect(
    clippy::unnecessary_wraps,
    reason = "a claim is optional: the cases write it as one"
)]
fn s(v: &str) -> Option<String> {
    Some(String::from(v))
}

fn id() -> IdClaims {
    IdClaims {
        iss: s("https://id"),
        aud: vec![String::from("code-web")],
        azp: None,
        sub: s("ada"),
        sid: s("s1"),
        nonce: s("n"),
        exp: Some(1600),
    }
}

#[test]
fn an_id_token_checks_azp_per_oidc() {
    // Single audience with matching azp is accepted.
    let single_matching = IdClaims {
        azp: s("code-web"),
        ..id()
    };
    assert!(
        single_matching
            .check("https://id", "code-web", "n", NOW)
            .is_ok()
    );

    // Multi-audience with matching azp is accepted.
    let multi_matching = IdClaims {
        aud: vec![String::from("code-web"), String::from("other")],
        azp: s("code-web"),
        ..id()
    };
    assert!(
        multi_matching
            .check("https://id", "code-web", "n", NOW)
            .is_ok()
    );

    // Multi-audience without azp or with another azp is refused; single-audience with wrong azp too.
    for wrong in [
        IdClaims {
            aud: vec![String::from("code-web"), String::from("other")],
            azp: None,
            ..id()
        },
        IdClaims {
            aud: vec![String::from("code-web"), String::from("other")],
            azp: s("other"),
            ..id()
        },
        IdClaims {
            azp: s("other"),
            ..id()
        },
    ] {
        assert_eq!(
            wrong.check("https://id", "code-web", "n", NOW),
            Err(IdRefusal::NotOurs)
        );
    }
}

#[test]
fn an_id_token_names_the_account_and_its_session() {
    let (account, sid) = id().check("https://id", "code-web", "n", NOW).unwrap();
    assert_eq!((account.sub, sid), (Sub::new("ada"), Sid::new("s1")));
}

#[test]
fn an_id_token_of_another_issuer_client_or_nonce_is_refused() {
    for wrong in [
        IdClaims {
            iss: s("https://other"),
            ..id()
        },
        IdClaims {
            aud: vec![String::from("localixd")],
            ..id()
        },
        IdClaims {
            nonce: s("m"),
            ..id()
        },
        IdClaims {
            nonce: None,
            ..id()
        },
    ] {
        assert_eq!(
            wrong.check("https://id", "code-web", "n", NOW),
            Err(IdRefusal::NotOurs)
        );
    }
    let late = IdClaims {
        exp: Some(1000),
        ..id()
    };
    assert_eq!(
        late.check("https://id", "code-web", "n", NOW),
        Err(IdRefusal::Expired)
    );
    let bare = IdClaims { sid: None, ..id() };
    assert_eq!(
        bare.check("https://id", "code-web", "n", NOW),
        Err(IdRefusal::Incomplete)
    );
}

fn logout() -> LogoutClaims {
    LogoutClaims {
        iss: s("https://id"),
        aud: vec![String::from("code-web")],
        iat: Some(990),
        event: true,
        nonce: false,
        jti: s("j"),
        sid: s("s1"),
        sub: s("ada"),
    }
}

#[test]
fn a_logout_token_ends_its_sid_else_its_account() {
    let (target, jti) = logout().check("https://id", "code-web", NOW).unwrap();
    assert_eq!(
        (target, jti.as_str()),
        (LogoutTarget::Session(Sid::new("s1")), "j")
    );
    let by_sub = LogoutClaims {
        sid: None,
        ..logout()
    };
    assert_eq!(
        by_sub.check("https://id", "code-web", NOW).map(|t| t.0),
        Ok(LogoutTarget::Account(Sub::new("ada")))
    );
}

#[test]
fn a_logout_token_stale_or_malformed_is_refused() {
    let cases = [
        (
            LogoutClaims {
                iat: Some(879),
                ..logout()
            },
            LogoutRefusal::Stale,
        ),
        (
            LogoutClaims {
                iat: Some(1121),
                ..logout()
            },
            LogoutRefusal::Stale,
        ),
        (
            LogoutClaims {
                event: false,
                ..logout()
            },
            LogoutRefusal::Malformed,
        ),
        (
            LogoutClaims {
                nonce: true,
                ..logout()
            },
            LogoutRefusal::Malformed,
        ),
        (
            LogoutClaims {
                jti: None,
                ..logout()
            },
            LogoutRefusal::Malformed,
        ),
        (
            LogoutClaims {
                sid: None,
                sub: None,
                ..logout()
            },
            LogoutRefusal::Malformed,
        ),
        (
            LogoutClaims {
                aud: vec![String::from("x")],
                ..logout()
            },
            LogoutRefusal::NotOurs,
        ),
    ];
    for (claims, refusal) in cases {
        assert_eq!(
            claims.check("https://id", "code-web", NOW).map(|t| t.0),
            Err(refusal)
        );
    }
}
