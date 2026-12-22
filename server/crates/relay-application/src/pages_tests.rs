//! Unit tests of the pages' tickets with fake ports: the origins served, a ticket issued for a
//! bearer and redeemed once as that bearer, its life cut to the bearer's end.

use super::{NoTicket, Pages};
use crate::gate::Admitted;
use crate::ports::{Entropy, Ticks};
use relay_domain::Sub;
use relay_domain::{Crypto, DeviceId, Moment, Purpose, TicketRefusal};
use std::sync::Arc;
use std::sync::atomic::{AtomicU8, Ordering};

struct Fakes(AtomicU8);

impl Ticks for Fakes {
    fn now(&self) -> Moment {
        Moment::from_millis(0)
    }
}

impl Entropy for Fakes {
    fn bytes(&self) -> [u8; 32] {
        [self.0.fetch_add(1, Ordering::SeqCst); 32]
    }
}

impl Crypto for Fakes {
    /// The bytes' first byte, again.
    fn sha256(&self, bytes: &[u8]) -> [u8; 32] {
        [bytes.first().copied().unwrap_or(0); 32]
    }
    fn verify(&self, _: &[u8; 32], _: &[u8], _: &[u8; 64]) -> bool {
        false
    }
}

const ORIGIN: &str = "http://127.0.0.1:5310";

fn pages() -> Pages {
    let fakes = Arc::new(Fakes(AtomicU8::new(1)));
    Pages::new(
        vec![("code-web".into(), ORIGIN.into())],
        Arc::clone(&fakes) as _,
        Arc::clone(&fakes) as _,
        fakes as _,
    )
}

fn page(exp: u64) -> Admitted {
    Admitted {
        account: Sub::new("ada"),
        token_digest: [9; 32],
        exp,
        client: "code-web".into(),
        grant: Some("g1".into()),
        mcp: false,
    }
}

#[test]
fn only_the_configured_origins_are_served() {
    let pages = pages();
    assert!(pages.serves(ORIGIN));
    assert!(!pages.serves("http://127.0.0.1:5311"));
    assert!(!pages.serves("http://127.0.0.1:5310/"));
}

#[test]
fn a_ticket_is_redeemed_once_as_the_bearer_it_was_issued_for() {
    let pages = pages();
    let machine = Purpose::Connect(DeviceId::of_key_digest(&[1; 32]));
    let (ticket, lives) = pages
        .issue(&page(2000), machine.clone(), ORIGIN, 1000)
        .unwrap();
    assert_eq!(lives, 30);
    let redeemed = pages.redeem(&ticket, &machine, Some(ORIGIN));
    assert_eq!(redeemed, Ok(page(2000)));
    let again = pages.redeem(&ticket, &machine, Some(ORIGIN));
    assert_eq!(again, Err(TicketRefusal::Unknown));
    let (other, _) = pages.issue(&page(2000), machine, ORIGIN, 1000).unwrap();
    let refused = pages.redeem(&other, &Purpose::Enroll, Some(ORIGIN));
    assert_eq!(refused, Err(TicketRefusal::Mismatch));
}

#[test]
fn an_origin_is_served_only_for_the_client_it_is_listed_under() {
    let pages = pages();
    assert!(pages.serves(ORIGIN) && pages.serves_for("code-web", ORIGIN));
    assert!(!pages.serves_for("localix-web", ORIGIN));
}

#[test]
fn a_ticket_lives_no_longer_than_its_bearer() {
    let pages = pages();
    let (_, lives) = pages
        .issue(&page(1010), Purpose::Enroll, ORIGIN, 1000)
        .unwrap();
    assert_eq!(lives, 10);
    let ended = pages.issue(&page(1000), Purpose::Enroll, ORIGIN, 1000);
    assert_eq!(ended, Err(NoTicket::Ended));
}
