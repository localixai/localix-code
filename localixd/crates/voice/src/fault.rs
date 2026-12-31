//! How a voice ends by itself, a panic included. A panic's own message may hold a piece of what was
//! said, so for the threads of a voice the hook writes nothing and keeps only where it was (S7).

use std::cell::RefCell;
use std::panic::{AssertUnwindSafe, catch_unwind, set_hook, take_hook};
use std::sync::Once;

use localixd_contracts::ext::voice::VoiceEnd;

/// The name of a voice's threads.
pub(crate) const VOICE: &str = "voice";

/// Why a voice ended by itself, and the log's words for it where there are any.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Fell {
    pub(crate) why: VoiceEnd,
    pub(crate) said: Option<String>,
}

impl Fell {
    /// Broken, for a reason the log is to have.
    pub(crate) fn broken(said: impl Into<String>) -> Self {
        Self {
            why: VoiceEnd::Broken,
            said: Some(said.into()),
        }
    }
}

impl From<VoiceEnd> for Fell {
    fn from(why: VoiceEnd) -> Self {
        Self { why, said: None }
    }
}

thread_local! {
    /// Where the last panic of this thread was.
    static PLACE: RefCell<Option<String>> = const { RefCell::new(None) };
}

/// From now on a panic of a voice's thread prints nothing; any other's is as it was.
fn quiet() {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| {
        let others = take_hook();
        set_hook(Box::new(move |panic| {
            let thread = std::thread::current();
            if thread.name() == Some(VOICE) {
                PLACE.replace(panic.location().map(ToString::to_string));
            } else {
                others(panic);
            }
        }));
    });
}

/// Runs a part of a voice's work; a panic in it is that voice's end and nothing else's.
pub(crate) fn guarded<T>(work: impl FnOnce() -> Result<T, Fell>) -> Result<T, Fell> {
    quiet();
    catch_unwind(AssertUnwindSafe(work)).unwrap_or_else(|_| {
        let place = PLACE.take().unwrap_or_default();
        Err(Fell::broken(format!("a panic at {place}")))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_panic_is_an_end_that_says_where_and_none_of_what_was_said() {
        let voice = std::thread::Builder::new().name(VOICE.to_owned());
        let work = || -> Result<(), Fell> { panic!("open the door") };
        let fell = voice.spawn(move || guarded(work)).unwrap().join();
        let Fell { why, said } = fell.unwrap().unwrap_err();
        let said = said.unwrap();
        assert_eq!(why, VoiceEnd::Broken);
        assert!(said.contains("fault.rs"), "{said}");
        assert!(!said.contains("door"), "{said}");
    }
}
