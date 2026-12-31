//! A panic on the threads a net is computed on, as the whole process sees it: a hook is the process's one, so this stands apart
//! from the crate's own tests (S7).

#![allow(
    clippy::panic,
    clippy::unwrap_used,
    reason = "test code: a panic is what is tested, and a broken expectation is the test's failure"
)]

use std::sync::atomic::{AtomicUsize, Ordering};

use localixd_nets::guard::{guarded, threads};
use rayon::prelude::*;

/// Panics that were written out.
static WRITTEN: AtomicUsize = AtomicUsize::new(0);

#[test]
fn a_panic_on_another_thread_writes_nothing_of_what_was_said() {
    std::panic::set_hook(Box::new(|_| {
        WRITTEN.fetch_add(1, Ordering::Relaxed);
    }));
    let threads = threads().unwrap();
    let told = || -> usize { panic!("open the door") };

    let why = threads.install(|| guarded(told)).unwrap_err();
    assert!(why.contains("guard.rs"), "{why}");
    let why = guarded(|| threads.install(told)).unwrap_err();
    assert!(!why.contains("door"), "{why}");
    // One that waits for the others.
    let shared = || (0..64).into_par_iter().map(|_| told()).sum::<usize>();
    let why = threads.install(|| guarded(shared)).unwrap_err();
    assert!(!why.contains("door"), "{why}");
    assert_eq!(WRITTEN.load(Ordering::Relaxed), 0);

    // Any other thread's is as it was.
    let other = std::thread::Builder::new().spawn(told).unwrap();
    assert!(other.join().is_err());
    assert_eq!(WRITTEN.load(Ordering::Relaxed), 1);
}
