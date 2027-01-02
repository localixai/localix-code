//! Speaking in place of typing (`docs/protocol.md`, "`_ai.localix/voice/*`"): the packs of
//! languages brought to this machine, and a voice heard word by word. The files and what hears are
//! the shell's ([`Effect::Voice`], [`Input::Voice`]); what stays here is what is brought and which
//! languages are spoken (`shelf.rs`), who speaks (`speaking.rs`), and what the machine says
//! back (`saying.rs`).
//!
//! A voice is its connection's: only it gives the sound, hears the words, ends it, and it ends with
//! the connection. One a connection, [`VOICES`] a machine, ten minutes each. The models the first
//! voice reads stay in memory for the next and are let go [`KEPT_MS`] after the last, one due
//! moment armed as the last ends and forgotten as another begins (E5); so are the nets a text is said with. A voice's final words have a
//! deadline ([`LAST_MS`]); past it that voice alone ends. The log says that a voice ended and why,
//! never a word or a sound of it (S7).
//!
//! [`Effect::Voice`]: crate::Effect::Voice
//! [`Input::Voice`]: crate::Input::Voice

mod call;
mod said;
mod saying;
mod shelf;
mod speaking;

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::ext::voice::VoiceFault;

use crate::io::{VoiceCall, VoiceEvent, VoiceFound};
use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::{ConnId, Effect, HarnessConn, Level, Log, World};

pub use call::{Call, Note};
use saying::Text;
use shelf::Shelf;
use speaking::Speaking;

/// The most voices heard on a machine at once.
pub const VOICES: usize = 4;
/// How long the models stay in memory after the last voice, and what speaks after the last text.
pub const KEPT_MS: u64 = 60_000;
/// How long a voice's final words may take.
pub const LAST_MS: u64 = 30_000;

/// What is due.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Due {
    /// The models were kept long enough after the last voice.
    Idle,
    /// What speaks was kept long enough after the last text.
    Silent,
    /// A voice is as long as one may be.
    Long(u32),
    /// A voice's final words did not come.
    Last(u32),
}

/// Speaking on this machine.
#[derive(Debug, Default)]
pub struct Voice {
    shelf: Shelf,
    /// Whether this machine can record a voice itself.
    microphone: bool,
    /// The connections told of every change.
    readers: BTreeSet<ConnId>,
    /// The voices heard now, by the number what hears knows them by.
    voices: BTreeMap<u32, Speaking>,
    /// The texts being said, by the number what speaks knows them by.
    texts: BTreeMap<u32, Text>,
    /// The last number given to a bring, a voice or a text.
    last: u32,
}

impl Voice {
    /// Speaking with what the shell found.
    #[must_use]
    pub fn new(found: VoiceFound) -> Self {
        Self {
            microphone: found.microphone,
            shelf: Shelf::new(found),
            ..Self::default()
        }
    }

    /// Whether a voice is heard or a text said now, which a daemon whose program was replaced waits for.
    #[must_use]
    pub fn speaks(&self) -> bool {
        !self.voices.is_empty() || !self.texts.is_empty()
    }

    fn number(&mut self) -> u32 {
        self.last = self.last.wrapping_add(1);
        self.last
    }

    /// The shell's word on the files or on a voice.
    pub(crate) fn heard(&mut self, world: &mut World, event: VoiceEvent) {
        match event {
            VoiceEvent::Coming { job, got, size } => {
                if self.shelf.coming(job, got, size) {
                    self.tell(world);
                }
            }
            VoiceEvent::Brought { job } => self.brought(world, job, Ok(())),
            VoiceEvent::NotBrought { job, why } => self.brought(world, job, Err(why)),
            VoiceEvent::Spoilt { item, size } => {
                if self.shelf.spoilt(&item, size) {
                    world.log(Log::new(Level::Warn, "voice.spoilt"));
                    self.tell(world);
                }
            }
            VoiceEvent::Said(said) => self.said(world, said),
            VoiceEvent::Spoke(spoke) => self.spoke(world, spoke),
        }
    }

    /// A bring is over: the languages that waited for it are on, and everyone is told.
    fn brought(&mut self, world: &mut World, job: u32, ended: Result<(), VoiceFault>) {
        let Some(calls) = self.shelf.over(job, ended) else {
            return;
        };
        let line = match ended {
            Ok(()) => Log::new(Level::Info, "voice.brought"),
            Err(why) => Log::new(Level::Warn, "voice.not_brought").with("why", format!("{why:?}")),
        };
        world.log(line);
        ask(world, calls);
        self.tell(world);
    }
}

fn ask(world: &mut World, calls: impl IntoIterator<Item = VoiceCall>) {
    world.out.extend(calls.into_iter().map(Effect::Voice));
}

impl Machine for Voice {
    type Call = Call;
    type Note = Note;
    type Waiting = machine::Unfilled;
    type Due = Due;
    type HarnessCall = machine::Unfilled;
    type HarnessNote = machine::Unfilled;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        match call {
            Call::Read(_) => self.answer(world, from),
            Call::Add(asked) => {
                let Self { shelf, last, .. } = self;
                let number = || {
                    *last = last.wrapping_add(1);
                    *last
                };
                let done = shelf.add(&asked.pack, asked.languages, number);
                self.changed(world, from, done);
            }
            Call::Remove(asked) => {
                let done = self.shelf.remove(&asked.pack);
                self.changed(world, from, done);
            }
            Call::Languages(asked) => {
                let done = self.shelf.choose(asked.languages);
                self.changed(world, from, done);
            }
            Call::Start(asked) => self.start(world, from, asked),
            Call::Finish(asked) => self.finish(world, from, &asked.voice),
            Call::Cancel(asked) => {
                self.hush(world, from.conn, &asked.voice);
                self.cancel(world, from, &asked.voice);
            }
            Call::Speech(asked) => {
                if !asked.on {
                    self.speechless(world);
                }
                let Self { shelf, last, .. } = self;
                let calls = shelf.speak(asked.on, || {
                    *last = last.wrapping_add(1);
                    *last
                });
                self.changed(world, from, Ok(calls));
            }
            Call::Say(asked) => self.say(world, from, asked),
        }
    }

    fn note(&mut self, world: &mut World, conn: ConnId, note: Note) {
        self.sound(world, conn, note.0);
    }

    fn harness_call(&mut self, _world: &mut World, _from: HarnessCaller, _: machine::Unfilled) {}

    fn harness_note(&mut self, _world: &mut World, _conn: HarnessConn, _: machine::Unfilled) {}

    /// Only [`Input::Voice`](crate::Input::Voice) says anything to speaking.
    fn answered(&mut self, _world: &mut World, _waiting: machine::Unfilled, _reply: Reply) {}

    fn due(&mut self, world: &mut World, due: Due) {
        self.came_due(world, due);
    }

    fn event(&mut self, _world: &mut World, _event: &machine::Event) {}

    fn closed(&mut self, world: &mut World, conn: ConnId) {
        self.readers.remove(&conn);
        self.left(world, conn);
        self.unheard(world, conn);
    }
}
