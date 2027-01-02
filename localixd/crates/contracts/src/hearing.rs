//! The port a voice is heard by (`docs/protocol.md`, "`_ai.localix/voice/*`"): what the core asks
//! of it and what it says back, the shell carrying both. `localixd-voice` hears with the models on
//! this machine; a test hears as its case tells. Nothing here is on the wire. What is said is a
//! person's words, so no value of it is ever given to the log (S7).

use crate::ext::voice::{LanguageCode, VoiceEnd, VoicePhrase, VoiceSound, VoiceSource};
use crate::wire::Share;

/// A language that may be spoken, and the file that hears it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Spoken {
    /// The language.
    pub code: LanguageCode,
    /// The file's plain name in the daemon's folder of them.
    pub file: String,
    /// The per cent at which that file, asked whether one who speaks it has finished, is right as often as not; none, it was
    /// never measured, and nothing is told of it.
    pub ends: Option<u8>,
}

/// A voice to be heard.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Asked {
    /// The core's number for it, never given twice.
    pub voice: u32,
    /// Who records it.
    pub source: VoiceSource,
    /// What may be spoken in it: one at least.
    pub languages: Vec<Spoken>,
    /// Names likely to be said.
    pub phrases: Vec<VoicePhrase>,
}

/// What is asked of what hears.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Order {
    /// Hear a voice.
    Start(Asked),
    /// The next sound of a voice its client records.
    Sound {
        /// The voice's number.
        voice: u32,
        /// Its samples, whole ones.
        samples: VoiceSound,
    },
    /// A voice is over: say its final words.
    Finish(u32),
    /// Forget a voice, and let its microphone go at once.
    Cancel(u32),
    /// Nobody has spoken for a while: let go of the models in memory.
    LetGo,
}

impl Order {
    /// The voice it is about.
    #[must_use]
    pub const fn voice(&self) -> Option<u32> {
        match self {
            Self::Start(asked) => Some(asked.voice),
            Self::Sound { voice, .. } | Self::Finish(voice) | Self::Cancel(voice) => Some(*voice),
            Self::LetGo => None,
        }
    }
}

/// What is said of a voice, by its number.
#[derive(Debug, Clone, PartialEq)]
pub enum Said {
    /// Its words so far.
    Heard {
        /// The voice.
        voice: u32,
        /// Words that only grow.
        settled: String,
        /// Words after them that may still change.
        open: String,
        /// How loud it is now.
        level: Share,
        /// The language it is heard in, once it is known.
        language: Option<LanguageCode>,
        /// How likely who speaks has finished; none while they speak, or where nothing tells it.
        done: Option<Share>,
    },
    /// Its final words, after [`Order::Finish`]; nothing more is said of it.
    Finished {
        /// The voice.
        voice: u32,
        /// All of them; empty when nothing was said.
        text: String,
        /// The language they were heard in; none where none was.
        language: Option<LanguageCode>,
    },
    /// It ended by itself; nothing more is said of it.
    Ended {
        /// The voice.
        voice: u32,
        /// Why.
        why: VoiceEnd,
    },
}

/// What hears. An order is taken without waiting: what comes of it is said later, by a way of its
/// own the shell gave it.
pub trait Hearing: Send {
    /// Takes an order; one for a voice that is over is passed by.
    ///
    /// # Errors
    /// Why the order's voice ended by it: nothing more is said of that voice.
    fn order(&mut self, order: Order) -> Result<(), VoiceEnd>;
}
