//! Unit tests of a page's tickets: one use whatever comes of it, the life of 30 seconds or the
//! bearer's end, a ticket for another purpose, machine or origin refused, and the bound.

use super::{Bearer, Purpose, TICKETS_MOST, TicketRefusal, Tickets, ticket_life};
use crate::Sub;
use crate::{DeviceId, Moment, Span};
use alloc::string::String;

fn bearer() -> Bearer {
    Bearer {
        account: Sub::new("ada"),
        token_digest: [7; 32],
        exp: 1000,
        grant: Some(String::from("g1")),
        client: String::from("code-web"),
    }
}

fn machine(n: u8) -> DeviceId {
    DeviceId::of_key_digest(&[n; 32])
}

const ORIGIN: &str = "http://127.0.0.1:5310";

fn issued(tickets: &mut Tickets, digest: u8, purpose: Purpose) -> bool {
    let what = (bearer(), purpose, String::from(ORIGIN));
    tickets.issue(
        [digest; 32],
        what,
        Moment::from_millis(0),
        Span::from_secs(30),
    )
}

#[test]
fn a_ticket_opens_one_socket_and_then_is_unknown() {
    let mut tickets = Tickets::default();
    assert!(issued(&mut tickets, 1, Purpose::Enroll));
    let now = Moment::from_millis(1000);
    let first = tickets.redeem(&[1; 32], &Purpose::Enroll, Some(ORIGIN), now);
    assert_eq!(first, Ok(bearer()));
    let again = tickets.redeem(&[1; 32], &Purpose::Enroll, Some(ORIGIN), now);
    assert_eq!(again, Err(TicketRefusal::Unknown));
    let never = tickets.redeem(&[2; 32], &Purpose::Enroll, Some(ORIGIN), now);
    assert_eq!(never, Err(TicketRefusal::Unknown));
}

#[test]
fn another_purpose_machine_or_origin_is_refused_and_spends_the_ticket() {
    let mut tickets = Tickets::default();
    let now = Moment::from_millis(1);
    let cases = [
        (Purpose::Enroll, Some(ORIGIN)),
        (Purpose::Connect(machine(2)), Some(ORIGIN)),
        (Purpose::Connect(machine(1)), Some("http://127.0.0.1:5311")),
        (Purpose::Connect(machine(1)), None),
    ];
    for (n, (purpose, origin)) in (1u8..).zip(cases) {
        assert!(issued(&mut tickets, n, Purpose::Connect(machine(1))));
        let refused = tickets.redeem(&[n; 32], &purpose, origin, now);
        assert_eq!(refused, Err(TicketRefusal::Mismatch));
        let spent = tickets.redeem(&[n; 32], &Purpose::Connect(machine(1)), Some(ORIGIN), now);
        assert_eq!(spent, Err(TicketRefusal::Unknown));
    }
}

#[test]
fn a_ticket_past_its_life_is_unknown_and_goes_when_another_is_issued() {
    let mut tickets = Tickets::default();
    assert!(issued(&mut tickets, 1, Purpose::Enroll));
    let late = Moment::from_millis(30_001);
    let refused = tickets.redeem(&[1; 32], &Purpose::Enroll, Some(ORIGIN), late);
    assert_eq!(refused, Err(TicketRefusal::Unknown));
    assert!(issued(&mut tickets, 2, Purpose::Enroll));
    let what = (bearer(), Purpose::Enroll, String::from(ORIGIN));
    assert!(tickets.issue([3; 32], what, late, Span::from_secs(30)));
    assert_eq!(tickets.len(), 1);
}

#[test]
fn a_ticket_lives_thirty_seconds_or_to_the_bearers_end() {
    assert_eq!(ticket_life(1000, 900), Some(Span::from_secs(30)));
    assert_eq!(ticket_life(1000, 990), Some(Span::from_secs(10)));
    assert_eq!(ticket_life(1000, 1000), None);
    assert_eq!(ticket_life(1000, 2000), None);
}

#[test]
fn no_more_than_the_bound_are_held() {
    let mut tickets = Tickets::default();
    for n in 0..TICKETS_MOST {
        let digest = u32::try_from(n).unwrap().to_be_bytes();
        let mut key = [0u8; 32];
        key[..4].copy_from_slice(&digest);
        let what = (bearer(), Purpose::Enroll, String::from(ORIGIN));
        assert!(tickets.issue(key, what, Moment::from_millis(0), Span::from_secs(30)));
    }
    assert!(!issued(&mut tickets, 0xff, Purpose::Enroll));
    assert!(!tickets.is_empty());
}
