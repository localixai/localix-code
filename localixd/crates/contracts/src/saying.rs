//! The port a text is spoken by (`docs/protocol.md`, "`_ai.localix/voice/say`"): what the core asks of
//! it and what it says back, the shell carrying both. `localixd-speech` speaks with the files on this
//! machine; a test speaks as its case tells. Nothing here is on the wire, and no value of it is ever
//! given to the log: it holds an agent's words to a person (S7).

use crate::ext::speech::VoiceSpeaker;
use crate::ext::voice::{LanguageCode, VoiceEnd, VoiceSound};

/// A text to be said.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Text {
    /// The core's number for it, never given twice.
    pub voice: u32,
    /// The words.
    pub words: String,
    /// The language they are in.
    pub language: LanguageCode,
    /// Who says them.
    pub speaker: VoiceSpeaker,
}

/// What is asked of what speaks.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SayOrder {
    /// Say a text.
    Say(Text),
    /// Say it no further.
    Cancel(u32),
    /// Let go of what speaking keeps in memory; a text said still keeps its own until its end.
    LetGo,
}

impl SayOrder {
    /// The text it is about, where it is about one.
    #[must_use]
    pub const fn voice(&self) -> Option<u32> {
        match self {
            Self::Say(text) => Some(text.voice),
            Self::Cancel(voice) => Some(*voice),
            Self::LetGo => None,
        }
    }
}

/// What comes of a text, by its number.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Spoke {
    /// Its next sound.
    Sound {
        /// The text's number.
        voice: u32,
        /// The samples, as `voice/spoke` carries them.
        samples: VoiceSound,
    },
    /// It is over; nothing more comes of it.
    Over {
        /// The text's number.
        voice: u32,
        /// Why it was not said to its end; none, it was.
        why: Option<VoiceEnd>,
    },
}

/// What speaks. An order is taken without waiting: what comes of it is told later, by a way of its
/// own the shell gave it.
pub trait Saying: Send {
    /// The languages it speaks well.
    fn languages(&self) -> Vec<LanguageCode>;

    /// Takes an order; one for a text that is over is passed by.
    ///
    /// # Errors
    /// Why the order's text ended by it: nothing more comes of it.
    fn order(&mut self, order: SayOrder) -> Result<(), VoiceEnd>;
}
