//! How a voice ends by itself, a panic included.

use localixd_contracts::ext::voice::VoiceEnd;
use localixd_nets::guard;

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

/// Runs a part of a voice's work; a panic in it is that voice's end and nothing else's.
pub(crate) fn guarded<T>(work: impl FnOnce() -> Result<T, Fell>) -> Result<T, Fell> {
    guard::guarded(work).unwrap_or_else(|why| Err(Fell::broken(why)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_panic_is_a_voices_end() {
        let fell = guarded(|| -> Result<(), Fell> { panic!("open the door") });
        let Fell { why, said } = fell.unwrap_err();
        assert_eq!(why, VoiceEnd::Broken);
        assert!(said.is_some_and(|said| said.contains("fault.rs")));
    }
}
