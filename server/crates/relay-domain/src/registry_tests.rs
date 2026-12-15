//! Unit tests of presence: a newer link replaces the older, a stale unlink changes nothing, the
//! account's limit, the list per account, and the spare's life.

use super::{Arrival, Handles, Limits, Registry};
use crate::Sub;
use crate::{ConnId, DeviceId, Hello, Refused};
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
