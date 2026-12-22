//! Unit tests of the pages' enrolment sockets: an account's devices bounded, a device held taking
//! its own place, one that passes to another account counted there alone, and nothing left of a
//! socket that ended.

use super::PageSockets;
use relay_domain::{Close, ConnId, DeviceId, Sub};
use tokio::sync::mpsc;

fn device(n: u8) -> DeviceId {
    DeviceId::of_id(&[n; 16])
}

fn hold(all: &PageSockets, account: &str, n: u8, conn: u64) -> Result<(), Close> {
    let (tx, _) = mpsc::channel(1);
    let conn = ConnId::new(conn);
    all.hold((&Sub::new(account), &device(n)), conn, tx)
}

#[test]
fn an_account_holds_the_sockets_of_so_many_devices() {
    let all = PageSockets::new(2);
    assert_eq!(hold(&all, "a", 1, 1), Ok(()));
    assert_eq!(hold(&all, "a", 2, 2), Ok(()));
    assert_eq!(hold(&all, "a", 3, 3), Err(Close::Limited));
    assert_eq!(hold(&all, "a", 2, 4), Ok(()), "its own place");
    assert_eq!(hold(&all, "b", 3, 5), Ok(()), "another account");
    all.leave(&device(2), ConnId::new(2));
    assert_eq!(hold(&all, "a", 4, 6), Err(Close::Limited), "replaced");
    all.leave(&device(2), ConnId::new(4));
    assert_eq!(hold(&all, "a", 4, 7), Ok(()));
}

#[test]
fn a_device_that_passes_to_another_account_counts_there_alone() {
    let all = PageSockets::new(1);
    assert_eq!(hold(&all, "a", 1, 1), Ok(()));
    assert_eq!(hold(&all, "b", 1, 2), Ok(()));
    assert_eq!(hold(&all, "a", 2, 3), Ok(()));
    assert_eq!(hold(&all, "b", 3, 4), Err(Close::Limited));
    all.leave(&device(1), ConnId::new(2));
    all.leave(&device(2), ConnId::new(3));
    assert!(all.book().accounts.is_empty());
    assert!(all.of(&device(1)).is_none());
}
