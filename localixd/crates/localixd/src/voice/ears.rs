//! What hears a voice and says a text: `localixd-voice` and `localixd-speech`. A test gives its own in
//! their place ([`super::Voice::start`]).

use std::path::Path;

use localixd_contracts::hearing::{Hearing, Said};
use localixd_contracts::saying::{Saying, Spoke};
use localixd_core::{Level, Log};

use super::Lines;
use super::installed::Installed;
use super::manifest::Bits;

/// Where what is said of a voice goes: called on a thread that may wait, never on the runtime's.
pub type Say = Box<dyn Fn(Said) + Send + Sync>;

/// Where what comes of a text goes: as [`Say`].
pub type Tell = Box<dyn Fn(Spoke) + Send + Sync>;

/// What hears and speaks, made.
pub struct Ears {
    /// The port.
    pub hearing: Box<dyn Hearing>,
    /// Whether this machine records a voice itself.
    pub microphone: bool,
    /// What speaks; none, nothing does.
    pub saying: Option<Box<dyn Saying>>,
}

impl std::fmt::Debug for Ears {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "Ears(microphone: {})", self.microphone)
    }
}

/// The daemon's own, over the models in `files`; why a voice fell is a line of `log`.
#[must_use]
pub fn ears(files: Installed, (say, tell): (Say, Tell), log: Lines) -> Ears {
    let lines = log.clone();
    let trouble = move |why| lines.write(&Log::new(Level::Warn, "voice.fell").with("why", why));
    let silent = move |why| log.write(&Log::new(Level::Warn, "voice.silent").with("why", why));
    let speeches = localixd_speech::Speeches::new(files.clone(), tell, silent);
    Ears {
        hearing: Box::new(localixd_voice::Voices::new(files, say, trouble)),
        microphone: localixd_voice::records(),
        saying: Some(Box::new(speeches)),
    }
}

/// The net in the file `from`, kept in so few bits.
///
/// # Errors
/// Why it could not be read.
pub(super) fn pack(from: &Path, bits: Bits) -> Result<Vec<u8>, String> {
    let bits = match bits {
        Bits::Four => localixd_speech::Bits::Four,
        Bits::Eight => localixd_speech::Bits::Eight,
    };
    let file = std::fs::File::open(from).map_err(|error| error.to_string())?;
    localixd_speech::pack(std::io::BufReader::new(file), bits).map_err(|error| error.to_string())
}
