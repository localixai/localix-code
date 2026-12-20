//! Unit tests of presence: a newer link replaces the older, a stale unlink changes nothing, the
//! account's limit, the list per account, and the spare's life.

use super::{Arrival, Handles, Limits, Registry};
use crate::Sub;
use crate::{ClientWord, ConnId, DeviceId, Hello, Refused};
use alloc::vec::Vec;

/// Handles as plain numbers: the connection each belongs to.
struct Plain;

impl Handles for Plain {
    type Link = u64;
    type Spare = u64;
    type Deliver = u64;
}

const LIMITS: Limits = Limits {
    streams_per_device: 2,
    machines_per_account: 2,
};

fn device(n: u8) -> DeviceId {
    DeviceId::of_key_digest(&[n; 32])
}

fn arrival(account: &str, n: u8, conn: u64) -> Arrival<u64> {
    let hello = Hello::new("name", "host", "1.0.0", [n; 32]).unwrap();
    Arrival {
        grant: None,
        account: Sub::new(account),
        device: device(n),
        conn: ConnId::new(conn),
        hello,
        since: 7,
        link: conn,
    }
}

#[test]
fn a_newer_link_of_a_device_replaces_the_older_with_its_spare() {
    let mut registry = Registry::<Plain>::new(LIMITS);
    assert!(registry.link(arrival("a", 1, 10)).unwrap().is_none());
    assert_eq!(
        registry.offer_spare(&device(1), ConnId::new(11), 11).ok(),
        Some(None)
    );
    let left = registry.link(arrival("a", 1, 20)).unwrap().unwrap();
    assert_eq!(
        (left.link, left.conn, left.spare),
        (10, ConnId::new(10), Some(11))
    );
}

#[test]
fn only_the_current_link_s_end_takes_a_machine_away() {
    let mut registry = Registry::<Plain>::new(LIMITS);
    registry.link(arrival("a", 1, 10)).unwrap();
    registry.link(arrival("a", 1, 20)).unwrap();
    assert!(registry.unlink(&device(1), ConnId::new(10)).is_none());
    assert_eq!(registry.machines(&Sub::new("a")).len(), 1);
    let gone = registry.unlink(&device(1), ConnId::new(20)).unwrap();
    assert_eq!((gone.link, gone.spare), (20, None));
    assert_eq!(registry.machines(&Sub::new("a")).len(), 0);
    assert_eq!(registry.machine_count(), 0);
}

#[test]
fn an_account_holds_at_most_its_limit_of_machines_and_lists_only_its_own() {
    let mut registry = Registry::<Plain>::new(LIMITS);
    registry.link(arrival("a", 1, 1)).unwrap();
    registry.link(arrival("a", 2, 2)).unwrap();
    assert!(matches!(
        registry.link(arrival("a", 3, 3)),
        Err(Refused::Limited)
    ));
    assert!(
        registry.link(arrival("a", 2, 4)).is_ok(),
        "a replacement is not one more"
    );
    registry.link(arrival("b", 3, 5)).unwrap();
    let listed: Vec<_> = registry
        .machines(&Sub::new("a"))
        .into_iter()
        .map(|m| m.device)
        .collect();
    assert_eq!(listed.len(), 2);
    assert!(listed.contains(&device(1)) && listed.contains(&device(2)));
    assert_eq!(registry.machines(&Sub::new("b"))[0].since, 7);
    let links: Vec<_> = registry
        .account_links(&Sub::new("a"))
        .map(|(_, l)| *l)
        .collect();
    assert_eq!(
        links,
        [1, 4],
        "each link of the account, the newest of a device"
    );
}

#[test]
fn a_spare_needs_a_link_and_only_its_own_end_removes_it() {
    let mut registry = Registry::<Plain>::new(LIMITS);
    assert_eq!(
        registry.offer_spare(&device(1), ConnId::new(1), 1).err(),
        Some(1)
    );
    registry.link(arrival("a", 1, 5)).unwrap();
    assert_eq!(
        registry.offer_spare(&device(1), ConnId::new(6), 6).ok(),
        Some(None)
    );
    assert_eq!(
        registry.offer_spare(&device(1), ConnId::new(7), 7).ok(),
        Some(Some(6))
    );
    assert_eq!(registry.drop_spare(&device(1), ConnId::new(6)), None);
    assert_eq!(registry.drop_spare(&device(1), ConnId::new(7)), Some(7));
    assert_eq!(registry.links().count(), 1);
}

#[test]
fn a_device_s_link_is_found_while_it_holds_one() {
    let mut registry = Registry::<Plain>::new(LIMITS);
    assert_eq!(registry.link_of(&device(1)), None);
    registry.link(arrival("a", 1, 5)).unwrap();
    assert_eq!(registry.link_of(&device(1)), Some(&5));
}

#[test]
fn a_machine_on_its_link_admits_as_its_hello_says_for_its_own_account_alone() {
    let mut registry = Registry::<Plain>::new(LIMITS);
    assert_eq!(registry.admission_of(&Sub::new("a"), &device(1)), None);
    let mut on = arrival("a", 1, 1);
    on.hello = on
        .hello
        .admitting(crate::Admission::Account, Some(crate::Platform::Linux));
    assert!(registry.link(on).is_ok());
    assert!(registry.link(arrival("a", 2, 2)).is_ok());
    assert_eq!(
        registry.admission_of(&Sub::new("a"), &device(1)),
        Some(crate::Admission::Account)
    );
    assert_eq!(
        registry.admission_of(&Sub::new("a"), &device(2)),
        Some(crate::Admission::Log)
    );
    assert_eq!(registry.admission_of(&Sub::new("b"), &device(1)), None);
}

#[test]
fn a_link_is_found_by_the_grant_it_opened_with_and_says_whether_it_reads_the_clients_word() {
    let mut registry = Registry::<Plain>::new(LIMITS);
    let mut said = arrival("a", 1, 1);
    said.grant = Some("g1".into());
    said.hello = said.hello.admitting(crate::Admission::Log, None);
    assert!(registry.link(said).is_ok());
    assert!(registry.link(arrival("a", 2, 2)).is_ok());
    let a = Sub::new("a");
    assert_eq!(registry.device_of_grant(&a, "g1"), Some(device(1)));
    assert_eq!(registry.device_of_grant(&a, "g2"), None);
    assert_eq!(registry.device_of_grant(&Sub::new("b"), "g1"), None);
    let words: Vec<_> = [(&a, 1, true), (&a, 1, false), (&a, 2, true)]
        .into_iter()
        .map(|(account, n, member)| registry.client_word(account, &device(n), member))
        .collect();
    assert_eq!(
        words,
        [
            Some(ClientWord::Member),
            Some(ClientWord::Guest),
            Some(ClientWord::Member)
        ]
    );
}

#[test]
fn a_machine_off_its_link_or_another_accounts_has_no_word_that_can_be_decided() {
    let mut registry = Registry::<Plain>::new(LIMITS);
    let mut said = arrival("a", 1, 1);
    said.hello = said.hello.admitting(crate::Admission::Account, None);
    assert!(registry.link(said).is_ok());
    assert_eq!(registry.client_word(&Sub::new("b"), &device(1), true), None);
    assert_eq!(registry.client_word(&Sub::new("a"), &device(3), true), None);
    drop(registry.unlink(&device(1), ConnId::new(1)));
    assert_eq!(registry.client_word(&Sub::new("a"), &device(1), true), None);
}
