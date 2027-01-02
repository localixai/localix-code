//! Work of a voice whose panic ends that voice and nothing else. A panic's own message may hold a piece of what was said, so
//! nothing of it is written: only where it was is kept. A net is computed on threads of its own too: a panic crosses from one
//! of them to whoever waits for it, but it is said where it was, so they are made here and do such work alone.

use std::cell::{Cell, RefCell};
use std::panic::{AssertUnwindSafe, catch_unwind, set_hook, take_hook};
use std::sync::Once;

use rayon::{ThreadPool, ThreadPoolBuildError, ThreadPoolBuilder};

use crate::os::{Multiplies as _, Native};

thread_local! {
    /// Whether this thread is at such work now.
    static GUARDED: Cell<bool> = const { Cell::new(false) };
    /// Where its last panic was.
    static PLACE: RefCell<Option<String>> = const { RefCell::new(None) };
}

/// From now on a panic in guarded work prints nothing; any other's is as it was.
fn quiet() {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| {
        let others = take_hook();
        set_hook(Box::new(move |panic| {
            if GUARDED.get() {
                PLACE.replace(panic.location().map(ToString::to_string));
            } else {
                others(panic);
            }
        }));
    });
}

/// Where products are shared out over threads, those are at such work too; a Mac's are not, and it is spared them.
fn shared() {
    static ONCE: Once = Once::new();
    if !Native::IS_ONE {
        // An error is that they are there already.
        ONCE.call_once(|| drop(at_work().build_global()));
    }
}

/// Threads that do such work alone, as many as the machine has unless it is said otherwise.
fn at_work() -> ThreadPoolBuilder {
    let always = |_| {
        quiet();
        GUARDED.set(true);
    };
    ThreadPoolBuilder::new()
        .thread_name(|at| format!("nets-{at}"))
        .start_handler(always)
}

/// Threads to compute a net on, which end as they are let go: four of the fast cores at most, for more only wait for the slowest,
/// and the rest of the machine goes on with its own work.
///
/// # Errors
/// When the system gives none.
pub fn threads() -> Result<ThreadPool, ThreadPoolBuildError> {
    let most = std::thread::available_parallelism().map_or(1, |all| (all.get() / 2).clamp(1, 4));
    at_work().num_threads(most).build()
}

/// Does `work`.
///
/// # Errors
/// It panicked: where, and nothing it would have said.
pub fn guarded<T>(work: impl FnOnce() -> T) -> Result<T, String> {
    quiet();
    shared();
    let was = GUARDED.replace(true);
    let done = catch_unwind(AssertUnwindSafe(work));
    GUARDED.set(was);
    done.map_err(|panic| {
        // Dropped unread.
        drop(panic);
        // One of a thread it waited for was said there, and only that there was one crosses over.
        PLACE.take().map_or_else(
            || "a panic on another thread".to_owned(),
            |place| format!("a panic at {place}"),
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_panic_is_an_end_that_says_where_and_none_of_what_was_said() {
        assert_eq!(guarded(|| 1), Ok(1));
        let why = guarded(|| -> () { panic!("open the door") }).unwrap_err();
        assert!(why.contains("guard.rs"), "{why}");
        assert!(!why.contains("door"), "{why}");
        // One inside another is told by the inner alone, and the outer goes on.
        let both = guarded(|| guarded(|| -> () { panic!("again") }).is_err());
        assert_eq!(both, Ok(true));
    }
}
