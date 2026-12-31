//! The texts being said: the port [`Saying`] carried out, each text on a thread of its own, so an order is never waited for.
//! The nets are read as a text begins and let go with it: that takes less time than a word, and nothing of them stays in the
//! memory of a machine that is silent.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::Builder;

use localixd_contracts::ext::speech::VoiceSpeaker;
use localixd_contracts::ext::voice::{LanguageCode, VOICE_SOUND_BYTES, VoiceEnd, VoiceSound};
use localixd_contracts::saying::{SayOrder, Saying, Spoke, Text};

use localixd_nets::guard::guarded;

use crate::fault::Unspoken;
use crate::speaker::{RATE, Speaker};
use crate::text::sentences;

/// The languages the nets were taught; in any other they read the letters as they would in none.
const TAUGHT: [&str; 31] = [
    "en", "ko", "ja", "ar", "bg", "cs", "da", "de", "el", "es", "et", "fi", "fr", "hi", "hr", "hu",
    "id", "it", "lt", "lv", "nl", "pl", "pt", "ro", "ru", "sk", "sl", "sv", "tr", "uk", "vi",
];
/// A breath between two sentences, in samples.
const BREATH: usize = RATE as usize / 5;

/// The most texts on a thread at once, those told to end and not there yet among them: each holds nets of its own.
const THREADS: usize = 4;

type Tell = Arc<dyn Fn(Spoke) + Send + Sync>;
type Trouble = Arc<dyn Fn(String) + Send + Sync>;

/// Every text said on this machine now. Dropped, all are silent.
pub struct Speeches {
    folder: PathBuf,
    /// Whether each is still wanted.
    texts: BTreeMap<u32, Arc<AtomicBool>>,
    /// Held by every thread too, so its count is theirs and one more.
    running: Arc<()>,
    tell: Tell,
    trouble: Trouble,
}

impl std::fmt::Debug for Speeches {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "Speeches({})", self.texts.len())
    }
}

impl Speeches {
    /// Speaks with the files in `folder`, none of them read yet. What comes of a text goes to `tell` and why one was not said to
    /// `trouble`, each called on that text's thread, which may wait there.
    pub fn new(
        folder: PathBuf,
        tell: impl Fn(Spoke) + Send + Sync + 'static,
        trouble: impl Fn(String) + Send + Sync + 'static,
    ) -> Self {
        Self {
            folder,
            texts: BTreeMap::new(),
            running: Arc::new(()),
            tell: Arc::new(tell),
            trouble: Arc::new(trouble),
        }
    }

    fn say(&mut self, text: Text) -> Result<(), VoiceEnd> {
        // Those that are over hold theirs no more.
        self.texts.retain(|_, wanted| Arc::strong_count(wanted) > 1);
        if Arc::strong_count(&self.running) > THREADS {
            (self.trouble)("texts that were ended have not stopped".to_owned());
            return Err(VoiceEnd::Broken);
        }
        let wanted = Arc::new(AtomicBool::new(true));
        let voice = text.voice;
        let one = One {
            folder: self.folder.clone(),
            text,
            wanted: Arc::clone(&wanted),
            tell: Arc::clone(&self.tell),
        };
        let (trouble, running) = (Arc::clone(&self.trouble), Arc::clone(&self.running));
        let thread = Builder::new().name("speech".to_owned());
        let begun = thread.spawn(move || {
            let said = guarded(|| one.say()).unwrap_or_else(|why| Err(why.into()));
            let why = said.err().map(|why| {
                trouble(why.to_string());
                VoiceEnd::Broken
            });
            drop(running);
            (one.tell)(Spoke::Over { voice, why });
        });
        begun.map_err(|why| {
            (self.trouble)(format!("no thread for a text: {why}"));
            VoiceEnd::Broken
        })?;
        self.texts.insert(voice, wanted);
        Ok(())
    }
}

impl Saying for Speeches {
    fn languages(&self) -> Vec<LanguageCode> {
        let codes = TAUGHT.into_iter().map(str::to_owned);
        codes
            .filter_map(|code| LanguageCode::try_from(code).ok())
            .collect()
    }

    fn order(&mut self, order: SayOrder) -> Result<(), VoiceEnd> {
        match order {
            SayOrder::Say(text) => self.say(text),
            SayOrder::Cancel(voice) => {
                if let Some(wanted) = self.texts.remove(&voice) {
                    wanted.store(false, Ordering::Relaxed);
                }
                Ok(())
            }
        }
    }
}

impl Drop for Speeches {
    fn drop(&mut self) {
        for wanted in self.texts.values() {
            wanted.store(false, Ordering::Relaxed);
        }
    }
}

/// One text on its thread.
struct One {
    folder: PathBuf,
    text: Text,
    wanted: Arc<AtomicBool>,
    tell: Tell,
}

impl One {
    fn say(&self) -> Result<(), Unspoken> {
        let code = self.text.language.as_str();
        let language = if TAUGHT.contains(&code) { code } else { "na" };
        let on = || self.wanted.load(Ordering::Relaxed);
        let speaker = Speaker::open(&self.folder)?;
        // The nets took a moment to read, and another text may have been asked for since.
        if !on() {
            return Ok(());
        }
        let name = match self.text.speaker {
            VoiceSpeaker::Female => "F1",
            VoiceSpeaker::Male => "M1",
        };
        let manner = Speaker::manner(&self.folder, name)?;
        for sentence in sentences(&self.text.words) {
            let Some(mut sound) = speaker.say(&sentence, language, &manner, on)? else {
                return Ok(());
            };
            sound.resize(sound.len() + BREATH, 0.0);
            for part in sound.chunks(VOICE_SOUND_BYTES / 2) {
                if !on() {
                    return Ok(());
                }
                (self.tell)(Spoke::Sound {
                    voice: self.text.voice,
                    samples: VoiceSound::from(samples(part)),
                });
            }
        }
        Ok(())
    }
}

/// Sound as 16-bit samples, the low byte first.
fn samples(sound: &[f32]) -> Vec<u8> {
    let whole = sound.iter().map(|one| {
        let one = localixd_nets::numbers::whole((one * 32_768.0).round());
        let most = one.clamp(i16::MIN.into(), i16::MAX.into());
        i16::try_from(most).unwrap_or_default()
    });
    whole.flat_map(i16::to_le_bytes).collect()
}
