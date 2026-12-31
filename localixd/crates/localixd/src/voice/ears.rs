//! What hears a voice and says a text, chosen when the daemon is built: `localixd-voice` and `localixd-speech` with the feature `voice`,
//! nothing without it. A test gives its own in its place ([`super::Voice::start`]).

use std::path::Path;

use localixd_contracts::hearing::{Hearing, Said};
use localixd_contracts::saying::{Saying, Spoke};

use super::Lines;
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

/// This build's own, over the models in `folder`; why a voice fell is a line of `log`.
#[cfg(feature = "voice")]
#[must_use]
pub fn ears(folder: &Path, (say, tell): (Say, Tell), log: Lines) -> Option<Ears> {
    use localixd_core::{Level, Log};

    let lines = log.clone();
    let trouble = move |why| lines.write(&Log::new(Level::Warn, "voice.fell").with("why", why));
    let silent = move |why| log.write(&Log::new(Level::Warn, "voice.silent").with("why", why));
    let speeches = localixd_speech::Speeches::new(folder.to_owned(), tell, silent);
    Some(Ears {
        hearing: Box::new(localixd_voice::Voices::new(folder.to_owned(), say, trouble)),
        microphone: localixd_voice::records(),
        saying: Some(Box::new(speeches)),
    })
}

/// The net in the file `from`, kept in so few bits.
///
/// # Errors
/// Why it could not be read.
#[cfg(feature = "voice")]
pub(super) fn pack(from: &Path, bits: Bits) -> Result<Vec<u8>, String> {
    let bits = match bits {
        Bits::Four => localixd_speech::Bits::Four,
        Bits::Eight => localixd_speech::Bits::Eight,
    };
    let file = std::fs::File::open(from).map_err(|error| error.to_string())?;
    localixd_speech::pack(std::io::BufReader::new(file), bits).map_err(|error| error.to_string())
}

/// None: this daemon was built without speaking, and brings nothing to speak with.
///
/// # Errors
/// Always.
#[cfg(not(feature = "voice"))]
pub(super) fn pack(_: &Path, _: Bits) -> Result<Vec<u8>, String> {
    Err("this daemon was built without speaking".to_owned())
}

/// None: this daemon was built without hearing.
#[cfg(not(feature = "voice"))]
#[must_use]
pub fn ears(_: &Path, _: (Say, Tell), _: Lines) -> Option<Ears> {
    None
}
