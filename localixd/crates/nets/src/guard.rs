//! Work of a voice whose panic ends that voice and nothing else. A panic's own message may hold a piece of what was said, so
//! nothing of it is written: only where it was is kept.

use std::cell::{Cell, RefCell};
use std::panic::{AssertUnwindSafe, catch_unwind, set_hook, take_hook};
use std::sync::Once;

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

/// Does `work`.
///
/// # Errors
/// It panicked: where, and nothing it would have said.
pub fn guarded<T>(work: impl FnOnce() -> T) -> Result<T, String> {
    quiet();
    let was = GUARDED.replace(true);
    let done = catch_unwind(AssertUnwindSafe(work));
    GUARDED.set(was);
    done.map_err(|panic| {
        // Dropped unread.
        drop(panic);
        format!("a panic at {}", PLACE.take().unwrap_or_default())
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
