//! Unit tests of admission: the origin's form, each claim judged, the key refresh's gap.

use super::{Address, KeyRefresh, Policy, Refusal, TokenClaims};
use crate::{ClientId, Sub, Timestamp};
use crate::{Moment, Span};
use alloc::string::String;
use alloc::vec;

fn policy() -> Policy {
    Policy {
        issuer: String::from("https://account.example"),
        address: Address::parse("https://relay.example").unwrap(),
        clients: vec![ClientId::new("localixd")],
        pages: vec![ClientId::new("code-web"), ClientId::new("localix-web")],
        mcp_resources: vec![Address::parse("https://mcp.example/computer").unwrap()],
        mcp_devices: vec![],
    }
}

fn claims() -> TokenClaims {
    TokenClaims {
        iss: String::from("https://account.example"),
        aud: vec![String::from("https://relay.example")],
        client_id: String::from("localixd"),
        sub: String::from("ada"),
        exp: 1000,
        gid: None,
    }
}

#[test]
fn an_address_is_a_scheme_a_host_a_port_and_a_path_under_them() {
    for (good, path) in [
        ("https://relay.example", ""),
        ("https://code.localix.ai/relay", "/relay"),
        ("https://relay.example/a/b-c.d_e~f", "/a/b-c.d_e~f"),
        ("http://127.0.0.1:4000/relay", "/relay"),
    ] {
        let address = Address::parse(good).unwrap();
        assert_eq!((address.as_str(), address.path()), (good, path));
    }
    for good in [
        "https://code.localix.ai/relay",
        "https://relay.example:8443",
        "http://127.0.0.1:4000",
        "http://[::1]:4000",
        "http://localhost",
        "https://[2001:db8::1]",
    ] {
        assert_eq!(
            Address::parse(good).map(|o| String::from(o.as_str())),
            Some(String::from(good))
        );
    }
    for bad in [
        "",
        "relay.example",
        "https://",
        "https://relay.example/",
        "https://relay.example/relay/",
        "https://relay.example//relay",
        "https://relay.example/./relay",
        "https://relay.example/../relay",
        "https://relay.example/Relay",
        "https://relay.example/re lay",
        "https://relay.example/relay?x",
        "https://relay.example/relay#x",
        "http://relay.example/relay",
        "https://user@relay.example",
        "https://relay.example?x",
        "https://relay.example:port",
        "http://relay.example",
        "http://10.0.0.1",
        "wss://relay.example",
    ] {
        assert_eq!(Address::parse(bad), None, "{bad}");
    }
}

#[test]
fn a_good_token_names_its_account() {
    let now = Timestamp::from_secs(999);
    assert_eq!(policy().admit(&claims(), now), Ok(Sub::new("ada")));
    let many = TokenClaims {
        aud: vec![String::from("x"), String::from("https://relay.example")],
        ..claims()
    };
    assert_eq!(policy().admit(&many, now), Ok(Sub::new("ada")));
}

#[test]
fn each_wrong_claim_is_refused_for_its_reason() {
    let now = Timestamp::from_secs(999);
    let p = policy();
    let other = |c: TokenClaims| p.admit(&c, now).err();
    let iss = String::from("https://account.example/");
    assert_eq!(
        other(TokenClaims { iss, ..claims() }),
        Some(Refusal::OtherIssuer)
    );
    let aud = vec![String::from("https://account.example")];
    assert_eq!(
        other(TokenClaims { aud, ..claims() }),
        Some(Refusal::OtherAudience)
    );
    let client_id = String::from("app");
    assert_eq!(
        other(TokenClaims {
            client_id,
            ..claims()
        }),
        Some(Refusal::OtherClient)
    );
    assert_eq!(
        p.admit(&claims(), Timestamp::from_secs(1000)).err(),
        Some(Refusal::Expired)
    );
    let sub = String::new();
    assert_eq!(
        other(TokenClaims { sub, ..claims() }),
        Some(Refusal::BadToken)
    );
}

#[test]
fn the_keys_are_read_on_first_use_then_at_most_once_per_gap() {
    let mut r = KeyRefresh::new(Span::from_secs(30));
    assert!(r.claim(Moment::from_millis(5)));
    assert!(!r.claim(Moment::from_millis(5)));
    assert!(!r.claim(Moment::from_millis(30_004)));
    assert!(r.claim(Moment::from_millis(30_005)));
    assert!(!r.claim(Moment::from_millis(40_000)));
}

#[test]
fn a_pages_token_is_taken_only_as_a_pages_and_a_devices_only_as_a_devices() {
    let policy = policy();
    let page = TokenClaims {
        client_id: String::from("localix-web"),
        ..claims()
    };
    let now = Timestamp::from_secs(10);
    assert_eq!(policy.admit_page(&page, now), Ok(Sub::new("ada")));
    assert_eq!(policy.admit(&page, now), Err(Refusal::OtherClient));
    assert_eq!(policy.admit_page(&claims(), now), Err(Refusal::OtherClient));
    let other_aud = TokenClaims {
        aud: vec![String::from("https://other.example")],
        ..page.clone()
    };
    assert_eq!(
        policy.admit_page(&other_aud, now),
        Err(Refusal::OtherAudience)
    );
    let late = Timestamp::from_secs(2000);
    assert_eq!(policy.admit_page(&page, late), Err(Refusal::Expired));
    let no_pages = Policy {
        pages: vec![],
        ..policy
    };
    assert_eq!(no_pages.admit_page(&page, now), Err(Refusal::OtherClient));
}

#[test]
fn an_mcp_token_is_admitted_only_for_configured_resources_and_a_person() {
    let policy = policy();
    let now = Timestamp::from_secs(10);
    let mcp = TokenClaims {
        aud: vec![String::from("https://mcp.example/computer")],
        client_id: String::from("dyn-client-1"),
        ..claims()
    };
    assert_eq!(policy.admit_mcp(&mcp, now), Ok(Sub::new("ada")));
    assert_eq!(policy.admit(&mcp, now), Err(Refusal::OtherAudience));
    assert_eq!(policy.admit_page(&mcp, now), Err(Refusal::OtherAudience));
    let service = TokenClaims {
        sub: String::from("dyn-client-1"),
        ..mcp.clone()
    };
    assert_eq!(policy.admit_mcp(&service, now), Err(Refusal::OtherClient));
    assert_eq!(
        policy.admit_mcp(&claims(), now),
        Err(Refusal::OtherAudience)
    );
    assert_eq!(
        policy.admit_mcp(&mcp, Timestamp::from_secs(1000)),
        Err(Refusal::Expired)
    );
    let none = Policy {
        mcp_resources: vec![],
        ..policy
    };
    assert_eq!(none.admit_mcp(&mcp, now), Err(Refusal::OtherAudience));
}
