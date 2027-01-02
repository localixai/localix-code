//! The voices heard now: each on a thread of its own, spoken to over a line of its own that holds
//! so much and no more. An order is never waited for: a voice that does not take what it is given
//! for the whole of its line stands still, and is ended.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, SyncSender, TrySendError, sync_channel};
use std::thread::{Builder, JoinHandle};

use localixd_contracts::ext::voice::{VoiceEnd, VoiceSource};
use localixd_contracts::hearing::{Asked, Hearing, Order, Said};
use localixd_nets::files::Files;

use crate::fault::{Fell, VOICE, guarded};
use crate::hearing::{Over, Part, Voice};
use crate::models::{Models, Shelf};
use crate::os::{Microphone, Native};
use crate::start::Answered;

/// How many parts wait for a voice: a hundred seconds of its sound, while its models are read.
const WAITING: usize = 1024;
/// The most voices on a thread at once, those told to end and not there yet among them: twice what
/// the core lets speak.
const THREADS: usize = 8;

/// Where what is said of a voice goes, from its own thread; it may wait there.
type Say = Arc<dyn Fn(Said) + Send + Sync>;
/// Where the log's words go: why a voice fell, never a word of it (S7).
type Trouble = Arc<dyn Fn(String) + Send + Sync>;

/// One voice, as its orders reach it. Dropped, it is forgotten.
struct Line {
    to: SyncSender<Part>,
    over: Over,
    thread: JoinHandle<()>,
}

impl Drop for Line {
    fn drop(&mut self) {
        self.over.forget();
        // Wakes one that waits for a sound; one whose line is full does not wait.
        drop(self.to.try_send(Part::Finish));
    }
}

/// Every voice heard on this machine, and the models they are heard with. Dropped, all are let go,
/// the microphone at once.
pub struct Voices {
    shelf: Shelf,
    lines: BTreeMap<u32, Line>,
    /// Held by every thread too, so its count is theirs and one more.
    running: Arc<()>,
    /// Whether the microphone's permission is settled, for every voice after the first.
    answered: Answered,
    say: Say,
    trouble: Trouble,
}

impl std::fmt::Debug for Voices {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "Voices({})", self.lines.len())
    }
}

impl Voices {
    /// Hears with the models of `files`, none of them read yet. What is said goes to `say` and why
    /// a voice fell to `trouble`, each called on that voice's thread.
    pub fn new(
        files: impl Files + 'static,
        say: impl Fn(Said) + Send + Sync + 'static,
        trouble: impl Fn(String) + Send + Sync + 'static,
    ) -> Self {
        Self {
            shelf: Shelf::new(Arc::new(files)),
            lines: BTreeMap::new(),
            running: Arc::new(()),
            answered: Answered::default(),
            say: Arc::new(say),
            trouble: Arc::new(trouble),
        }
    }

    fn start(&mut self, asked: Asked) -> Result<(), VoiceEnd> {
        self.lines.retain(|_, line| !line.thread.is_finished());
        if Arc::strong_count(&self.running) > THREADS {
            (self.trouble)("voices that were ended have not stopped".to_owned());
            return Err(VoiceEnd::Broken);
        }
        let number = asked.voice;
        let (to, parts) = sync_channel(WAITING);
        let over = Over::default();
        let heard = Heard {
            models: self.shelf.places(&asked.languages),
            asked,
            closer: to.clone(),
            over: over.clone(),
            answered: self.answered.clone(),
            say: Arc::clone(&self.say),
        };
        let (trouble, running) = (Arc::clone(&self.trouble), Arc::clone(&self.running));
        let thread = Builder::new().name(VOICE.to_owned()).spawn(move || {
            heard.run(&parts, &*trouble);
            drop(running);
        });
        let thread = thread.map_err(|error| {
            (self.trouble)(format!("no thread for a voice: {error}"));
            VoiceEnd::Broken
        })?;
        self.lines.insert(number, Line { to, over, thread });
        Ok(())
    }

    /// Hands a voice its next part; one that is over takes nothing.
    fn give(&mut self, voice: u32, part: Part) -> Result<(), VoiceEnd> {
        let given = self.lines.get(&voice).map(|line| line.to.try_send(part));
        if let Some(Err(TrySendError::Full(_))) = given {
            (self.trouble)("a voice stands still".to_owned());
            self.lines.remove(&voice);
            return Err(VoiceEnd::Broken);
        }
        Ok(())
    }
}

/// 16-bit samples, the low byte first, as the models take them.
pub(crate) fn samples(bytes: &[u8]) -> Vec<f32> {
    let (whole, _) = bytes.as_chunks::<2>();
    let samples = whole.iter().map(|sample| i16::from_le_bytes(*sample));
    samples.map(|it| f32::from(it) / 32_768.0).collect()
}

impl Hearing for Voices {
    fn order(&mut self, order: Order) -> Result<(), VoiceEnd> {
        match order {
            Order::Start(asked) => self.start(asked),
            Order::Sound {
                voice,
                samples: sound,
            } => self.give(voice, Part::Sound(samples(sound.as_bytes()))),
            Order::Finish(voice) => self.give(voice, Part::Finish),
            Order::Cancel(voice) => {
                self.lines.remove(&voice);
                Ok(())
            }
            Order::LetGo => {
                self.shelf.let_go();
                Ok(())
            }
        }
    }
}

/// A voice on its thread.
struct Heard {
    asked: Asked,
    models: Models,
    /// The way back into its line, for a voice recorded here that ends by itself.
    closer: SyncSender<Part>,
    over: Over,
    answered: Answered,
    say: Say,
}

impl Heard {
    fn run(self, parts: &Receiver<Part>, trouble: &dyn Fn(String)) {
        let (voice, say) = (self.asked.voice, Arc::clone(&self.say));
        let ended = guarded(|| match self.asked.source {
            VoiceSource::Client => self.hear(parts),
            VoiceSource::Machine => self.record::<Native>(parts),
        });
        // Its models are let go before anyone is told that it ended.
        drop(self);
        if let Err(Fell { why, said }) = ended {
            said.into_iter().for_each(trouble);
            say(Said::Ended { voice, why });
        }
    }

    fn hear(&self, parts: &Receiver<Part>) -> Result<(), Fell> {
        let models = self.models.clone().leased();
        let voice = Voice {
            asked: &self.asked,
            models: &models,
            parts,
            over: &self.over,
            answered: &self.answered,
            say: &*self.say,
        };
        voice.hear()
    }

    /// A voice this machine records: this thread holds the microphone and lets it go at the first
    /// word, asked for or the voice's own end, however busy the thread that hears is. The finish
    /// goes through the same line as the sound, so it comes after all that was heard before it.
    fn record<M: Microphone>(&self, asks: &Receiver<Part>) -> Result<(), Fell> {
        let (to, sound) = sync_channel(WAITING);
        let over = self.over.clone();
        let microphone = M::open(to.clone(), move |why| over.fell(why))?;
        std::thread::scope(|scope| {
            let hearing = Builder::new().name(VOICE.to_owned());
            let hearing = hearing.spawn_scoped(scope, move || {
                let ended = guarded(|| self.hear(&sound));
                drop(self.closer.try_send(Part::Finish));
                ended
            });
            let hearing = hearing.map_err(|error| Fell::broken(error.to_string()))?;
            while let Ok(Part::Sound(_)) = asks.recv() {}
            drop(microphone);
            // Taken once there is room, or refused as the voice is over.
            drop(to.send(Part::Finish));
            let ended = hearing.join();
            ended.unwrap_or_else(|_| Err(Fell::broken("the voice's thread")))
        })
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc::SyncSender;

    use super::*;

    static LET_GO: AtomicBool = AtomicBool::new(false);

    /// A microphone that hears nothing and says that it was let go.
    struct Deaf;

    impl Drop for Deaf {
        fn drop(&mut self) {
            LET_GO.store(true, Ordering::Release);
        }
    }

    impl Microphone for Deaf {
        fn present() -> bool {
            true
        }

        fn open(_: SyncSender<Part>, _: impl crate::os::OnFall) -> Result<Self, VoiceEnd> {
            Ok(Self)
        }
    }

    /// Nobody tells a voice that fell to end, so it has to let the microphone go itself.
    #[test]
    fn a_recorded_voice_that_falls_lets_the_microphone_go() {
        let (closer, asks) = sync_channel(WAITING);
        let heard = Heard {
            asked: Asked {
                voice: 1,
                source: VoiceSource::Machine,
                languages: Vec::new(),
                phrases: Vec::new(),
            },
            models: Models::new(Arc::new(PathBuf::new())),
            closer,
            over: Over::default(),
            answered: Answered::default(),
            say: Arc::new(|_| {}),
        };
        let fell = heard.record::<Deaf>(&asks).unwrap_err();
        assert_eq!(fell.why, VoiceEnd::Broken);
        assert!(LET_GO.load(Ordering::Acquire));
    }
}
