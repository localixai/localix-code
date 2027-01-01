//! The texts being said: the port [`Saying`] carried out, on a few threads of their own, so an order is never waited for. The nets
//! are read as the first text begins and are one for all of them; they stay for the next until they are let go, which is the
//! core's to say.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, SyncSender, TrySendError, sync_channel};
use std::sync::{Arc, OnceLock};
use std::thread::Builder;

use localixd_contracts::ext::speech::VoiceSpeaker;
use localixd_contracts::ext::voice::{LanguageCode, VOICE_SOUND_BYTES, VoiceEnd, VoiceSound};
use localixd_contracts::saying::{SayOrder, Saying, Spoke, Text};

use localixd_nets::files::Files;
use localixd_nets::guard::guarded;

use crate::fault::Unspoken;
use crate::speaker::{Manner, RATE, Speaker};
use crate::text::{PARTS, sentences};

/// The languages the nets were taught; in any other they read the letters as they would in none.
const TAUGHT: [&str; 31] = [
    "en", "ko", "ja", "ar", "bg", "cs", "da", "de", "el", "es", "et", "fi", "fr", "hi", "hr", "hu",
    "id", "it", "lt", "lv", "nl", "pl", "pt", "ro", "ru", "sk", "sl", "sv", "tr", "uk", "vi",
];
/// A breath between two sentences, in samples.
const BREATH: usize = RATE as usize / 5;
/// And inside one.
const PART_BREATH: usize = RATE as usize / 12;

/// So many texts are said at once; each thread takes one after another.
const THREADS: usize = 4;
/// So many wait for a thread, those told to end among them: nobody asks for more before the first is let go.
const WAITING: usize = 16;

type Tell = Arc<dyn Fn(Spoke) + Send + Sync>;
type Trouble = Arc<dyn Fn(String) + Send + Sync>;
/// The nets' place: empty until they are read, then they or why they could not be.
type Place = Arc<OnceLock<Result<Kept, Unspoken>>>;

/// What is read once for all texts.
#[derive(Debug)]
struct Kept {
    speaker: Speaker,
    /// Who speaks: a woman and a man, each once a text was said so.
    manners: [OnceLock<Manner>; 2],
}

impl Kept {
    fn open(files: &dyn Files) -> Result<Self, Unspoken> {
        Ok(Self {
            speaker: Speaker::open(files)?,
            manners: Default::default(),
        })
    }

    fn manner(&self, files: &dyn Files, who: VoiceSpeaker) -> Result<&Manner, Unspoken> {
        let [female, male] = &self.manners;
        let (place, name) = match who {
            VoiceSpeaker::Female => (female, "F1"),
            VoiceSpeaker::Male => (male, "M1"),
        };
        if let Some(manner) = place.get() {
            return Ok(manner);
        }
        // One that could not be read is tried again by the next text.
        let manner = Speaker::manner(files, name)?;
        Ok(place.get_or_init(|| manner))
    }
}

/// A thread that says one text after another.
struct Line {
    to: SyncSender<One>,
    /// Held by each of its texts until it is over, so its count is theirs and one more.
    busy: Arc<()>,
}

/// A text that is to be said, as it is told to end.
struct Said {
    wanted: Arc<AtomicBool>,
    /// The place of its thread.
    line: usize,
}

/// Every text said on this machine now. Dropped, all are silent.
pub struct Speeches {
    files: Arc<dyn Files>,
    place: Place,
    lines: Vec<Line>,
    texts: BTreeMap<u32, Said>,
    tell: Tell,
    trouble: Trouble,
}

impl std::fmt::Debug for Speeches {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "Speeches({})", self.texts.len())
    }
}

impl Speeches {
    /// Speaks with `files`, none of them read yet. What comes of a text goes to `tell` and why one was not said to
    /// `trouble`, each called on a thread of its own, which may wait there.
    pub fn new(
        files: impl Files + 'static,
        tell: impl Fn(Spoke) + Send + Sync + 'static,
        trouble: impl Fn(String) + Send + Sync + 'static,
    ) -> Self {
        Self {
            files: Arc::new(files),
            place: Place::default(),
            lines: Vec::new(),
            texts: BTreeMap::new(),
            tell: Arc::new(tell),
            trouble: Arc::new(trouble),
        }
    }

    fn say(&mut self, text: Text) -> Result<(), VoiceEnd> {
        // Those that are over hold theirs no more.
        self.texts
            .retain(|_, said| Arc::strong_count(&said.wanted) > 1);
        if matches!(self.place.get(), Some(Err(_))) {
            // They may be here by now.
            self.place = Place::default();
        }
        let wanted = Arc::new(AtomicBool::new(true));
        let voice = text.voice;
        let mut one = One {
            text,
            files: Arc::clone(&self.files),
            place: Arc::clone(&self.place),
            wanted: Arc::clone(&wanted),
            busy: Arc::default(),
        };
        for at in self.soonest()? {
            let line = &self.lines[at];
            one.busy = Arc::clone(&line.busy);
            match line.to.try_send(one) {
                Ok(()) => {
                    self.texts.insert(voice, Said { wanted, line: at });
                    return Ok(());
                }
                // Those that were told to end may fill a line whose thread has not come to them yet.
                Err(TrySendError::Full(back) | TrySendError::Disconnected(back)) => one = back,
            }
        }
        (self.trouble)("too many texts wait to be said".to_owned());
        Err(VoiceEnd::Broken)
    }

    /// The places of the threads, the one the next text is said soonest on first: where the fewest are to be said, and of those
    /// where the fewest are that were told to end and are not there yet. A new one is begun before a text waits for another.
    fn soonest(&mut self) -> Result<Vec<usize>, VoiceEnd> {
        let texts = &self.texts;
        let before = |(at, line): (usize, &Line)| {
            let said = texts.values().filter(|said| said.line == at).count();
            ((said, Arc::strong_count(&line.busy) - 1), at)
        };
        let mut lines: Vec<_> = self.lines.iter().enumerate().map(before).collect();
        lines.sort_unstable();
        let free = lines.first().is_some_and(|(waits, _)| *waits == (0, 0));
        if free || lines.len() == THREADS {
            return Ok(lines.into_iter().map(|(_, at)| at).collect());
        }
        let (to, texts) = sync_channel(WAITING);
        let (tell, trouble) = (Arc::clone(&self.tell), Arc::clone(&self.trouble));
        let thread = Builder::new().name("speech".to_owned());
        let begun = thread.spawn(move || run(&texts, &*tell, &*trouble));
        begun.map_err(|why| {
            (self.trouble)(format!("no thread for a text: {why}"));
            VoiceEnd::Broken
        })?;
        let busy = Arc::new(());
        self.lines.push(Line { to, busy });
        Ok(vec![self.lines.len() - 1])
    }
}

/// Says the texts of a line until nobody can give it another.
fn run(texts: &Receiver<One>, tell: &dyn Fn(Spoke), trouble: &dyn Fn(String)) {
    for one in texts {
        let voice = one.text.voice;
        let said = guarded(|| one.say(tell)).unwrap_or_else(|why| Err(Unspoken::read(why)));
        // Of one that was told to end it is no matter how it did.
        let why = said.err().filter(|_| one.on()).map(|why| {
            trouble(why.to_string());
            VoiceEnd::Broken
        });
        // It is over before anyone is told so.
        drop(one);
        tell(Spoke::Over { voice, why });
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
                if let Some(said) = self.texts.remove(&voice) {
                    said.wanted.store(false, Ordering::Relaxed);
                }
                Ok(())
            }
            SayOrder::LetGo => {
                // Threads end and the nets are let go with the last text that holds them.
                self.lines.clear();
                self.place = Place::default();
                // Their places are nobody's now; a text said still can be told to end.
                for said in self.texts.values_mut() {
                    said.line = usize::MAX;
                }
                Ok(())
            }
        }
    }
}

impl Drop for Speeches {
    fn drop(&mut self) {
        for said in self.texts.values() {
            said.wanted.store(false, Ordering::Relaxed);
        }
    }
}

/// One text on its way to be said.
struct One {
    text: Text,
    files: Arc<dyn Files>,
    place: Place,
    wanted: Arc<AtomicBool>,
    /// Its line's ([`Line::busy`]).
    busy: Arc<()>,
}

impl One {
    /// Whether it is wanted still.
    fn on(&self) -> bool {
        self.wanted.load(Ordering::Relaxed)
    }

    fn say(&self, tell: &dyn Fn(Spoke)) -> Result<(), Unspoken> {
        if !self.on() {
            return Ok(());
        }
        let code = self.text.language.as_str();
        let language = if TAUGHT.contains(&code) { code } else { "na" };
        let on = || self.on();
        let kept = self.place.get_or_init(|| Kept::open(&*self.files));
        let kept = kept.as_ref().map_err(Clone::clone)?;
        // The nets took a moment to read, and another text may have been asked for since.
        if !on() {
            return Ok(());
        }
        let manner = kept.manner(&*self.files, self.text.speaker)?;
        for sentence in sentences(&self.text.words) {
            let Some(mut sound) = kept.speaker.say(&sentence, language, manner, on)? else {
                return Ok(());
            };
            let breath = if sentence.ends_with(PARTS) {
                PART_BREATH
            } else {
                BREATH
            };
            sound.resize(sound.len() + breath, 0.0);
            for part in sound.chunks(VOICE_SOUND_BYTES / 2) {
                if !on() {
                    return Ok(());
                }
                tell(Spoke::Sound {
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
