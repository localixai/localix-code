//! What speaking in place of typing needs of this machine (`docs/protocol.md`,
//! "`_ai.localix/voice/*`"): the files, listed by this build (`voice/manifest.json`), brought into
//! the daemon's folder `voice/` and deleted from it (`keeper.rs`, `bring.rs`, `folder.rs`), and what
//! hears a voice with them, a port (`ears.rs`). Who speaks, what is brought and when the models are
//! let go is the core's to say (`localixd_core::voice`): [`Voice`] does it and says what came of it
//! as [`VoiceEvent`]s, without ever making the shell wait.

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use localixd_contracts::hearing::{Hearing, Said};
use localixd_contracts::saying::{Saying, Spoke};
use localixd_core::{Level, Log, VoiceCall, VoiceEvent, VoiceFound, VoiceItem};
use tokio::sync::{mpsc, watch};
use tokio::task::{JoinHandle, JoinSet};

mod bring;
mod ears;
mod folder;
mod keeper;
mod manifest;

pub use ears::{Ears, Say, Tell, ears};
use folder::Folder;
use keeper::{Want, Wanted};
use manifest::Manifest;

/// What this build has to speak with.
pub const LIST: &str = include_str!("voice/manifest.json");
/// How long the last change of the folder may take once the daemon ends.
const CLOSE_WITHIN: Duration = Duration::from_secs(2);

/// Where the lines speaking writes to the log go: given to it, since the log's own followers reach
/// back into the shell that speaking is under (R8).
#[derive(Clone)]
pub struct Lines(Arc<dyn Fn(&Log) + Send + Sync>);

impl Lines {
    /// Each line given to `write`.
    #[must_use]
    pub fn new(write: impl Fn(&Log) + Send + Sync + 'static) -> Self {
        Self(Arc::new(write))
    }

    fn write(&self, line: &Log) {
        (self.0)(line);
    }
}

impl std::fmt::Debug for Lines {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("Lines")
    }
}

/// Speaking, as `serve` keeps it.
pub struct Voice {
    wanted: watch::Sender<Wanted>,
    keeper: JoinHandle<()>,
    events: mpsc::Sender<VoiceEvent>,
    hearing: Box<dyn Hearing>,
    saying: Option<Box<dyn Saying>>,
}

impl std::fmt::Debug for Voice {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("Voice")
    }
}

impl Voice {
    /// Speaking in the daemon's folder `home` with the files of `list` ([`LIST`]), each event given
    /// to `events`, and what is found there. `ears` makes what hears over the folder of its models;
    /// where it makes none there is no speaking, and the core is told so.
    #[must_use]
    pub fn start(
        (home, list, log): (&Path, &str, Lines),
        ears: impl FnOnce(&Path, (Say, Tell), Lines) -> Option<Ears>,
        events: mpsc::Sender<VoiceEvent>,
    ) -> (Option<Self>, VoiceFound) {
        let manifest = Manifest::parse(list).unwrap_or_else(|error| {
            log.write(&Log::new(Level::Warn, "voice.no_list").with("error", error));
            Manifest::default()
        });
        let folder = Folder::open(home.join("voice"), manifest, log.clone());
        let said = events.clone();
        // Called on a voice's own thread, which may wait; the daemon ends when nobody listens.
        let say: Say = Box::new(move |said_| drop(said.blocking_send(VoiceEvent::Said(said_))));
        let spoke = events.clone();
        let tell: Tell = Box::new(move |it| drop(spoke.blocking_send(VoiceEvent::Spoke(it))));
        let Some(ears) = ears(folder.root(), (say, tell), log.clone()) else {
            let packs = folder.found(false, None);
            return (
                None,
                VoiceFound {
                    shared: None,
                    ..packs
                },
            );
        };
        let spoken = ears.saying.as_ref().map(|saying| saying.languages());
        let found = folder.found(ears.microphone, spoken);
        let (wanted, wants) = watch::channel(Wanted::default());
        let voice = Self {
            wanted,
            keeper: tokio::spawn(keeper::keep(folder, wants, events.clone(), log)),
            events,
            hearing: ears.hearing,
            saying: ears.saying,
        };
        (Some(voice), found)
    }

    /// Does what the core asks; what it has to wait for is one of `tasks`.
    pub fn call(&mut self, tasks: &mut JoinSet<()>, call: VoiceCall) {
        match call {
            VoiceCall::Bring { job, item } => self.want(item, Want::Here(job)),
            VoiceCall::Drop(item) => self.want(item, Want::Gone),
            VoiceCall::Keep(languages) => {
                (self.wanted).send_modify(|wanted| wanted.languages = Some(languages));
            }
            VoiceCall::Say(order) => {
                let voice = order.voice();
                let said = self.saying.as_mut().map(|saying| saying.order(order));
                if let Some(Err(why)) = said {
                    let events = self.events.clone();
                    let why = Some(why);
                    tasks.spawn(async move {
                        let over = VoiceEvent::Spoke(Spoke::Over { voice, why });
                        drop(events.send(over).await);
                    });
                }
            }
            VoiceCall::Hear(order) => {
                let voice = order.voice();
                if let (Err(why), Some(voice)) = (self.hearing.order(order), voice) {
                    let events = self.events.clone();
                    tasks.spawn(async move {
                        let ended = VoiceEvent::Said(Said::Ended { voice, why });
                        drop(events.send(ended).await);
                    });
                }
            }
        }
    }

    fn want(&self, item: VoiceItem, want: Want) {
        self.wanted.send_modify(|wanted| {
            wanted.items.insert(item, want);
        });
    }

    /// Lets every voice and the microphone go at once, and ends what is being brought once the last
    /// change is on the disk.
    pub async fn close(self) {
        let Self {
            wanted,
            keeper,
            hearing,
            saying,
            events: _,
        } = self;
        drop((hearing, saying));
        drop(wanted);
        drop(tokio::time::timeout(CLOSE_WITHIN, keeper).await);
    }
}
