//! Unit tests of the trust logs in memory: written only at the next `seq` after the entry they
//! follow, read back in pages, apart by account.

use super::MemoryTrust;
use relay_application::{Appended, Place, TrustStore as _};
use relay_domain::Sub;
use std::future::Future;
use std::pin::pin;
use std::task::{Context, Poll, Waker};

fn now_of<F: Future>(future: F) -> F::Output {
    match pin!(future).poll(&mut Context::from_waker(Waker::noop())) {
        Poll::Ready(out) => out,
        Poll::Pending => panic!("memory answers at once"),
    }
}

fn place(seq: u64, prev: u8, hash: u8) -> Place {
    Place {
        seq,
        prev: [prev; 32],
        hash: [hash; 32],
    }
}

#[test]
fn an_entry_goes_only_at_the_next_seq_after_the_tip() {
    let store = MemoryTrust::default();
    let one = Sub::new("one");
    let append = |at: Place, entry: &[u8]| now_of(store.append(&one, at, entry)).unwrap();
    assert_eq!(append(place(2, 0, 1), b"a"), Appended::Taken);
    assert_eq!(append(place(1, 9, 1), b"a"), Appended::Taken);
    assert_eq!(append(place(1, 0, 1), b"a"), Appended::Written);
    assert_eq!(
        append(place(1, 0, 2), b"b"),
        Appended::Taken,
        "the place is held"
    );
    assert_eq!(
        append(place(2, 2, 2), b"b"),
        Appended::Taken,
        "another prev"
    );
    assert_eq!(append(place(2, 1, 2), b"b"), Appended::Written);
    assert_eq!(append(place(3, 2, 3), b"c"), Appended::Written);
    reads_back(&store, &one);
}

fn reads_back(store: &MemoryTrust, one: &Sub) {
    let read = |after, most| now_of(store.entries(one, after, most)).unwrap();
    assert_eq!(read(0, 10), [b"a".to_vec(), b"b".to_vec(), b"c".to_vec()]);
    assert_eq!(read(1, 1), [b"b".to_vec()]);
    assert_eq!(read(3, 10), [] as [Vec<u8>; 0]);
    assert_eq!(
        now_of(store.entries(&Sub::new("two"), 0, 10)).unwrap(),
        [] as [Vec<u8>; 0]
    );
}
