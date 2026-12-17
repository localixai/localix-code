//! Unit tests of the account's computers over the in-test store: a row upserted when a link opens
//! and kept with its `seen` when it ends, the oldest row away giving way past the most, a machine
//! known by its token's grant to switch its remote access or leave, and a store that is down.

use super::Computers;
use crate::Clock;
use crate::ports::tests::{Store, now_of};
use relay_domain::{Admission, DeviceId, Hello, Platform, Sub, Timestamp};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

/// A wall clock a test moves.
struct Wall(AtomicU64);

impl Clock for Wall {
    fn now(&self) -> Timestamp {
        Timestamp::from_secs(self.0.load(Ordering::SeqCst))
    }
}

fn device(n: u8) -> DeviceId {
    DeviceId::of_id(&[n; 16])
}

fn hello(name: &str) -> Hello {
    Hello::new(name, "h.local", "1.0.0", [1; 32])
        .unwrap()
        .admitting(Admission::Account, Some(Platform::Linux))
}

fn account() -> Sub {
    Sub::new("user-1")
}

fn computers(most: u32) -> (Computers, Arc<Store>, Arc<Wall>) {
    let store = Arc::new(Store::default());
    let wall = Arc::new(Wall(AtomicU64::new(100)));
    let c = Computers::new(Arc::clone(&store) as _, Arc::clone(&wall) as _, most);
    (c, store, wall)
}

fn grant(g: &str) -> Option<String> {
    Some(String::from(g)).filter(|g| !g.is_empty())
}

#[test]
fn a_link_that_opens_upserts_its_row_with_remote_on_and_one_that_ends_leaves_it_seen() {
    let (c, _store, wall) = computers(16);
    now_of(c.linked(&account(), &device(1), &hello("box"), grant("g1"), &[])).unwrap();
    let rows = now_of(c.list(&account())).unwrap();
    assert_eq!(rows.len(), 1);
    let row = &rows[0];
    assert_eq!(
        (row.name.as_str(), row.remote, row.seen),
        ("box", true, 100)
    );
    assert_eq!(row.admission, Admission::Account);
    wall.0.store(250, Ordering::SeqCst);
    now_of(c.left(&account(), &device(1))).unwrap();
    let rows = now_of(c.list(&account())).unwrap();
    assert_eq!((rows.len(), rows[0].seen), (1, 250));
    assert_eq!(now_of(c.list(&Sub::new("user-2"))).unwrap().len(), 0);
}

#[test]
fn a_link_that_opens_again_takes_its_hello_and_turns_remote_on() {
    let (c, _store, _wall) = computers(16);
    now_of(c.linked(&account(), &device(1), &hello("box"), grant("g1"), &[])).unwrap();
    assert!(now_of(c.switch(&account(), Some("g1"), false)).unwrap());
    assert!(!now_of(c.list(&account())).unwrap()[0].remote);
    now_of(c.linked(&account(), &device(1), &hello("renamed"), grant("g2"), &[])).unwrap();
    let rows = now_of(c.list(&account())).unwrap();
    assert_eq!((rows.len(), rows[0].name.as_str()), (1, "renamed"));
    assert!(rows[0].remote);
    assert_eq!(rows[0].grant.as_deref(), Some("g2"));
}

#[test]
fn past_the_most_the_oldest_row_away_gives_way_to_a_new_machine() {
    let (c, _store, wall) = computers(2);
    now_of(c.linked(&account(), &device(1), &hello("one"), None, &[])).unwrap();
    wall.0.store(200, Ordering::SeqCst);
    now_of(c.linked(&account(), &device(2), &hello("two"), None, &[])).unwrap();
    wall.0.store(300, Ordering::SeqCst);
    // 1 is older but still holds its link: 2 gives way.
    let held = [device(1), device(3)];
    now_of(c.linked(&account(), &device(3), &hello("three"), None, &held)).unwrap();
    let mut names: Vec<String> = now_of(c.list(&account()))
        .unwrap()
        .into_iter()
        .map(|r| r.name)
        .collect();
    names.sort();
    assert_eq!(names, ["one", "three"]);
}

#[test]
fn a_machine_is_known_by_its_tokens_grant_and_another_grant_finds_no_row() {
    let (c, _store, _wall) = computers(16);
    now_of(c.linked(&account(), &device(1), &hello("box"), grant("g1"), &[])).unwrap();
    assert!(!now_of(c.switch(&account(), Some("g2"), false)).unwrap());
    assert!(!now_of(c.switch(&account(), None, false)).unwrap());
    assert!(!now_of(c.switch(&Sub::new("user-2"), Some("g1"), false)).unwrap());
    assert!(now_of(c.list(&account())).unwrap()[0].remote);
    assert_eq!(
        now_of(c.of_grant(&account(), Some("g1")))
            .unwrap()
            .map(|r| r.device),
        Some(device(1))
    );
}

#[test]
fn a_machine_that_leaves_takes_its_row_and_a_person_may_take_any_off() {
    let (c, _store, _wall) = computers(16);
    now_of(c.linked(&account(), &device(1), &hello("one"), grant("g1"), &[])).unwrap();
    now_of(c.linked(&account(), &device(2), &hello("two"), grant("g2"), &[])).unwrap();
    now_of(c.forget_self(&account(), Some("g1"))).unwrap();
    now_of(c.forget_self(&account(), Some("gone"))).unwrap();
    let rows = now_of(c.list(&account())).unwrap();
    assert_eq!(
        rows.iter().map(|r| r.device.clone()).collect::<Vec<_>>(),
        [device(2)]
    );
    now_of(c.forget(&account(), &device(2))).unwrap();
    now_of(c.forget(&account(), &device(9))).unwrap();
    assert_eq!(now_of(c.list(&account())).unwrap().len(), 0);
}

#[test]
fn the_admission_of_a_machine_away_is_its_rows() {
    let (c, _store, _wall) = computers(16);
    now_of(c.linked(&account(), &device(1), &hello("box"), None, &[])).unwrap();
    assert_eq!(
        now_of(c.admission_of(&account(), &device(1))).unwrap(),
        Some(Admission::Account)
    );
    assert_eq!(
        now_of(c.admission_of(&account(), &device(2))).unwrap(),
        None
    );
}

#[test]
fn a_store_that_is_down_is_told() {
    let (c, store, _wall) = computers(16);
    *store.down.lock().unwrap() = true;
    assert!(now_of(c.list(&account())).is_err());
    assert!(now_of(c.linked(&account(), &device(1), &hello("box"), None, &[])).is_err());
}
