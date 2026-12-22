//! Unit tests of admission with fake ports: keys fetched on first use and on an unknown `kid` at
//! most once per gap, every refusal of the policy, and the proof checked over the exact message.

use super::{Gate, GateConfig, GatePorts};
use crate::Clock;
use crate::ports::{Entropy, IssuerKey, IssuerKeys, KeysTaken, Ticks, TokenRead, TokenReader};
use relay_domain::{
    Address, Close, Crypto, DeviceId, Moment, Policy, Refusal, Span, TokenClaims, proof_message,
};
use relay_domain::{ClientId, Timestamp};
use std::future::Future;
use std::pin::pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll, Waker};

/// Runs a future the fakes make ready at once.
fn now_of<F: Future>(future: F) -> F::Output {
    match pin!(future).poll(&mut Context::from_waker(Waker::noop())) {
        Poll::Ready(out) => out,
        Poll::Pending => panic!("the fakes answer at once"),
    }
}

struct Fakes {
    millis: AtomicU64,
    /// The `kid`s the issuer publishes; `None` while it cannot be reached.
    published: Mutex<Option<Vec<&'static str>>>,
    fetches: AtomicU64,
}

impl Ticks for Fakes {
    fn now(&self) -> Moment {
        Moment::from_millis(self.millis.load(Ordering::SeqCst))
    }
}

impl Clock for Fakes {
    fn now(&self) -> Timestamp {
        Timestamp::from_secs(1_000)
    }
}

impl Entropy for Fakes {
    fn bytes(&self) -> [u8; 32] {
        [2; 32]
    }
}

impl Crypto for Fakes {
    fn sha256(&self, bytes: &[u8]) -> [u8; 32] {
        [u8::try_from(bytes.len()).unwrap_or(0); 32]
    }
    /// A signature is the message's length in its first byte and the key's first byte after it.
    fn verify(&self, key: &[u8; 32], message: &[u8], signature: &[u8; 64]) -> bool {
        signature[0] == u8::try_from(message.len()).unwrap_or(0) && signature[1] == key[0]
    }
}

impl IssuerKeys for Fakes {
    fn fetch(&self, taken: KeysTaken) {
        self.fetches.fetch_add(1, Ordering::SeqCst);
        let keys = self.published.lock().unwrap().clone().map(|kids| {
            kids.into_iter()
                .map(|kid| IssuerKey {
                    kid: kid.into(),
                    n: "n".into(),
                    e: "e".into(),
                })
                .collect()
        });
        taken(keys);
    }
}

/// Reads `<kid>|<iss>|<aud>|<client>|<exp>[|<sub>]`, signed when the kid is among the keys.
impl TokenReader for Fakes {
    fn read(&self, token: &str, keys: &[IssuerKey]) -> TokenRead {
        let parts: Vec<&str> = token.split('|').collect();
        let (kid, iss, aud, client, exp, sub) = match parts.as_slice() {
            [kid, iss, aud, client, exp] => (kid, iss, aud, client, exp, "user-1"),
            [kid, iss, aud, client, exp, sub] => (kid, iss, aud, client, exp, *sub),
            _ => return TokenRead::Bad,
        };
        if !keys.iter().any(|k| k.kid == *kid) {
            return TokenRead::UnknownKey;
        }
        TokenRead::Claims(TokenClaims {
            iss: (*iss).into(),
            aud: vec![(*aud).into()],
            client_id: (*client).into(),
            sub: sub.into(),
            exp: exp.parse().unwrap_or(0),
            gid: None,
        })
    }
}

const ORIGIN: &str = "https://relay.example";

fn gate(kids: Option<Vec<&'static str>>) -> (Gate, Arc<Fakes>) {
    let fakes = Arc::new(Fakes {
        millis: AtomicU64::new(0),
        published: Mutex::new(kids),
        fetches: AtomicU64::new(0),
    });
    let policy = Policy {
        issuer: "https://account".into(),
        address: Address::parse(ORIGIN).unwrap(),
        clients: vec![ClientId::new("localixd")],
        pages: vec![ClientId::new("localix-web")],
        mcp_resources: vec![Address::parse("https://mcp.example/computer").unwrap()],
        mcp_devices: vec![DeviceId::of_id(&[1; 16])],
    };
    let config = GateConfig {
        policy,
        proof: Span::from_secs(10),
        keys_refetch: Span::from_secs(30),
    };
    let ports = GatePorts {
        clock: Arc::clone(&fakes) as _,
        ticks: Arc::clone(&fakes) as _,
        entropy: Arc::clone(&fakes) as _,
        crypto: Arc::clone(&fakes) as _,
        reader: Arc::clone(&fakes) as _,
        issuer: Arc::clone(&fakes) as _,
    };
    (Gate::new(config, ports), fakes)
}

fn token(kid: &str) -> String {
    format!("{kid}|https://account|{ORIGIN}|localixd|2000")
}

#[test]
fn a_good_token_is_admitted_and_each_bad_claim_refused() {
    let (gate, _) = gate(Some(vec!["k1"]));
    let admitted = now_of(gate.admit(&token("k1"))).unwrap();
    assert_eq!(admitted.account.as_str(), "user-1");
    assert_eq!(
        admitted.token_digest,
        [u8::try_from(token("k1").len()).unwrap(); 32]
    );
    let refused = |t: &str| now_of(gate.admit(t)).unwrap_err();
    assert_eq!(
        refused(&format!("k1|https://other|{ORIGIN}|localixd|2000")),
        Refusal::OtherIssuer
    );
    assert_eq!(
        refused("k1|https://account|https://other.example|localixd|2000"),
        Refusal::OtherAudience
    );
    assert_eq!(
        refused(&format!("k1|https://account|{ORIGIN}|web|2000")),
        Refusal::OtherClient
    );
    assert_eq!(
        refused(&format!("k1|https://account|{ORIGIN}|localixd|999")),
        Refusal::Expired
    );
    assert_eq!(refused("garbage"), Refusal::BadToken);
}

#[test]
fn an_unknown_kid_reads_the_keys_again_at_most_once_per_gap() {
    let (gate, fakes) = gate(Some(vec!["k1"]));
    assert!(now_of(gate.warm()));
    *fakes.published.lock().unwrap() = Some(vec!["k1", "k2"]);
    fakes.millis.store(30_000, Ordering::SeqCst);
    assert!(
        now_of(gate.admit(&token("k2"))).is_ok(),
        "a new key is fetched"
    );
    assert_eq!(now_of(gate.admit(&token("k3"))), Err(Refusal::UnknownKey));
    assert_eq!(
        fakes.fetches.load(Ordering::SeqCst),
        2,
        "the gap holds back the third fetch"
    );
    fakes.millis.store(60_000, Ordering::SeqCst);
    assert_eq!(now_of(gate.admit(&token("k3"))), Err(Refusal::UnknownKey));
    assert_eq!(fakes.fetches.load(Ordering::SeqCst), 3);
    assert!(
        now_of(gate.admit(&token("k1"))).is_ok(),
        "known keys stay after a fetch"
    );
}

#[test]
fn with_no_keys_yet_a_token_waits_on_the_issuer() {
    let (gate, fakes) = gate(None);
    assert_eq!(
        now_of(gate.admit(&token("k1"))),
        Err(Refusal::KeysUnavailable)
    );
    *fakes.published.lock().unwrap() = Some(vec!["k1"]);
    assert_eq!(
        now_of(gate.admit(&token("k1"))),
        Err(Refusal::KeysUnavailable)
    );
    fakes.millis.store(30_000, Ordering::SeqCst);
    assert!(now_of(gate.admit(&token("k1"))).is_ok());
}

#[test]
fn the_proof_is_checked_over_the_exact_message_and_in_time() {
    let (gate, fakes) = gate(Some(vec!["k1"]));
    let admitted = now_of(gate.admit(&token("k1"))).unwrap();
    let digest = admitted.token_digest;
    let challenged = gate.challenge(admitted);
    let origin = Address::parse(ORIGIN).unwrap();
    let message = proof_message(&origin, challenged.challenge(), &digest);
    let mut signature = [0u8; 64];
    signature[0] = u8::try_from(message.len()).unwrap();
    signature[1] = 7;
    let proven = gate
        .prove(challenged.clone(), &[7; 32], &signature)
        .unwrap();
    assert_eq!(proven.account.as_str(), "user-1");
    assert_eq!(proven.device.as_str().len(), 32);
    assert_eq!(proven.key, [7; 32]);
    assert_eq!(
        gate.prove(challenged.clone(), &[8; 32], &signature),
        Err(Close::Proof)
    );
    fakes.millis.store(10_000, Ordering::SeqCst);
    assert_eq!(
        gate.prove(challenged, &[7; 32], &signature),
        Err(Close::Proof)
    );
}

#[test]
fn a_newer_token_renews_a_link_of_the_same_account_and_client() {
    let (gate, _) = gate(Some(vec!["k1"]));
    let admitted = now_of(gate.admit(&token("k1"))).unwrap();
    assert_eq!((admitted.exp, admitted.client.as_str()), (2000, "localixd"));
    let newer = format!("k1|https://account|{ORIGIN}|localixd|3000");
    assert_eq!(now_of(gate.renew(&newer, &admitted)), Ok(3000));
    let other = format!("k1|https://account|{ORIGIN}|localixd|3000|user-2");
    assert_eq!(
        now_of(gate.renew(&other, &admitted)),
        Err(Refusal::BadToken)
    );
    let mut web = admitted.clone();
    web.client = "web".into();
    assert_eq!(now_of(gate.renew(&newer, &web)), Err(Refusal::OtherClient));
    let old = format!("k1|https://account|{ORIGIN}|localixd|999");
    assert_eq!(now_of(gate.renew(&old, &admitted)), Err(Refusal::Expired));
}

#[test]
fn a_pages_token_is_admitted_as_a_page_alone() {
    let (gate, _) = gate(Some(vec!["k1"]));
    let page = format!("k1|https://account|{ORIGIN}|localix-web|2000");
    let admitted = now_of(gate.admit_page(&page)).unwrap();
    assert_eq!(admitted.client, "localix-web");
    assert_eq!(now_of(gate.admit(&page)).unwrap_err(), Refusal::OtherClient);
    assert_eq!(
        now_of(gate.admit_page(&token("k1"))).unwrap_err(),
        Refusal::OtherClient
    );
}

#[test]
fn a_refused_tokens_signed_claims_are_read_for_its_log_line_and_an_unsigned_ones_never() {
    let (gate, fakes) = gate(Some(vec!["k1"]));
    // Nothing is fetched to read them: with no key known yet, nothing is read.
    assert_eq!(gate.signed_claims(&token("k1")), None);
    assert_eq!(fakes.fetches.load(Ordering::SeqCst), 0);
    assert!(now_of(gate.warm()));
    let expired = format!("k1|https://account|{ORIGIN}|localixd|10");
    assert_eq!(now_of(gate.admit(&expired)), Err(Refusal::Expired));
    let claims = gate.signed_claims(&expired).unwrap();
    assert_eq!((claims.client_id.as_str(), claims.exp), ("localixd", 10));
    assert_eq!(fakes.fetches.load(Ordering::SeqCst), 1);
}

#[test]
fn a_token_no_key_held_signed_has_no_claims_read_and_fetches_nothing() {
    let (gate, fakes) = gate(Some(vec!["k1"]));
    assert!(now_of(gate.warm()));
    assert_eq!(gate.signed_claims(&token("k9")), None);
    assert_eq!(gate.signed_claims("not a token"), None);
    assert_eq!(fakes.fetches.load(Ordering::SeqCst), 1);
}

#[test]
fn admit_either_accepts_device_or_page_in_one_pass() {
    let (gate, _) = gate(Some(vec!["k1"]));
    let device = token("k1");
    let page = format!("k1|https://account|{ORIGIN}|localix-web|2000");
    let other = format!("k1|https://account|{ORIGIN}|unknown-client|2000");
    let (d, is_page) = now_of(gate.admit_either(&device)).unwrap();
    assert!(!is_page && d.client == "localixd");
    let (p, is_page) = now_of(gate.admit_either(&page)).unwrap();
    assert!(is_page && p.client == "localix-web");
    assert_eq!(
        now_of(gate.admit_either(&other)).unwrap_err(),
        Refusal::OtherClient
    );
    let mcp = "k1|https://account|https://mcp.example/computer|dyn-1|2000";
    assert_eq!(
        now_of(gate.admit_either(mcp)).unwrap_err(),
        Refusal::OtherAudience
    );
    assert_eq!(now_of(gate.admit_client(mcp)).unwrap().client, "dyn-1");
    let (listed, is_page) = now_of(gate.admit_list(mcp)).unwrap();
    assert!(!is_page && listed.client == "dyn-1");
}

#[test]
fn an_mcp_resources_token_opens_streams_from_its_servers_device_alone() {
    let (gate, _) = gate(Some(vec!["k1"]));
    let (server, other) = (DeviceId::of_id(&[1; 16]), DeviceId::of_id(&[2; 16]));
    let mcp = "k1|https://account|https://mcp.example/computer|dyn-1|2000";
    for admitted in [
        now_of(gate.admit_client(mcp)).unwrap(),
        now_of(gate.admit_list(mcp)).unwrap().0,
    ] {
        assert!(gate.opens_streams(&admitted, &server));
        assert!(!gate.opens_streams(&admitted, &other));
    }
    let own = now_of(gate.admit_client(&token("k1"))).unwrap();
    assert!(gate.opens_streams(&own, &other));
}
