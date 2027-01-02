//! What the machine says aloud: a text from the word to say it to its last sound, one a connection. A
//! new one takes the place of the one before, as a person who goes on to something else does. It ends
//! with its connection, or as its device may no longer write to an agent (S1).

use localixd_contracts::access::{Capability, Decision};
use localixd_contracts::ext::notifications::{Notify as _, VoiceSpokeNote, VoiceSpokenNote};
use localixd_contracts::ext::speech::{VoiceSayParams, VoiceSpoke, VoiceSpoken};
use localixd_contracts::ext::voice::{VoiceEnd, VoiceStartResult};
use localixd_contracts::ids::VoiceId;
use localixd_contracts::saying::{SayOrder, Spoke, Text as Words};
use localixd_contracts::wire::Open;

use super::said::refused;
use super::speaking::arm;
use super::{Due, KEPT_MS, Voice, ask};
use crate::io::VoiceCall;
use crate::machine::{self, Caller};
use crate::{ConnId, Level, Log, World};

/// A text being said.
#[derive(Debug)]
pub(super) struct Text {
    id: VoiceId,
    conn: ConnId,
}

impl Voice {
    /// Says a text to who asked.
    pub(super) fn say(&mut self, world: &mut World, from: Caller, asked: VoiceSayParams) {
        if !self.shelf.speaks() {
            let why = refused("nothing to speak with is here");
            return world.answer(from.conn, from.req, Err(why));
        }
        self.unheard(world, from.conn);
        let voice = self.number();
        let id = VoiceId::new(format!("s-{:016x}", world.random()));
        let words = Words {
            voice,
            words: asked.text.as_str().to_owned(),
            language: asked.language,
            speaker: asked.speaker,
        };
        ask(world, [VoiceCall::Say(SayOrder::Say(words))]);
        let conn = from.conn;
        let started = VoiceStartResult {
            voice: id.clone(),
            meta: None,
        };
        self.texts.insert(voice, Text { id, conn });
        world.disarm(&machine::Due::Voice(Due::Silent));
        world.answer_with(from.conn, from.req, &started);
    }

    /// Says the text `id` of `conn` no further; another's, or one that is over, is passed by.
    pub(super) fn hush(&mut self, world: &mut World, conn: ConnId, id: &VoiceId) {
        self.end_texts(world, |text| text.conn == conn && text.id == *id);
    }

    /// Nothing more is said to `conn`.
    pub(super) fn unheard(&mut self, world: &mut World, conn: ConnId) {
        self.end_texts(world, |text| text.conn == conn);
    }

    /// The grants changed: to who may write to no agent any more nothing is said either, and they are told so.
    pub(super) fn regranted_texts(&mut self, world: &mut World) {
        let peers = world.peers();
        let denied = |conn: ConnId| {
            peers.get(conn).is_none_or(|peer| {
                peer.grant().decisions.of(Capability::SessionsPrompt) == Decision::Deny
            })
        };
        let over: Vec<u32> = (self.texts.iter())
            .filter(|(_, text)| denied(text.conn))
            .map(|(number, _)| *number)
            .collect();
        self.break_off(world, over);
    }

    /// What the machine speaks with is to be deleted: nothing is said any more, those who asked are told so, and none of it stays
    /// in memory.
    pub(super) fn speechless(&mut self, world: &mut World) {
        if !self.shelf.speaks() {
            return;
        }
        self.break_off(world, self.texts.keys().copied().collect());
        world.disarm(&machine::Due::Voice(Due::Silent));
        let_go(world);
    }

    /// Ends these texts and tells those who asked.
    fn break_off(&mut self, world: &mut World, numbers: Vec<u32>) {
        for number in numbers {
            ask(world, [VoiceCall::Say(SayOrder::Cancel(number))]);
            if let Some(text) = self.take_text(world, number) {
                over(world, text, Some(VoiceEnd::Broken));
            }
        }
    }

    /// Takes a text out; the last minute of what speaks begins with the last of them.
    fn take_text(&mut self, world: &mut World, number: u32) -> Option<Text> {
        let text = self.texts.remove(&number)?;
        if self.texts.is_empty() {
            arm(world, KEPT_MS, Due::Silent);
        }
        Some(text)
    }

    /// Ends the texts that are `over`: their connection is gone, or has asked for that or for another, so nobody is told.
    fn end_texts(&mut self, world: &mut World, over: impl Fn(&Text) -> bool) {
        let numbers: Vec<u32> = (self.texts.iter())
            .filter(|(_, text)| over(text))
            .map(|(number, _)| *number)
            .collect();
        for number in numbers {
            ask(world, [VoiceCall::Say(SayOrder::Cancel(number))]);
            self.take_text(world, number);
        }
    }

    /// What came of a text; of one that was let go, it is nobody's.
    pub(super) fn spoke(&mut self, world: &mut World, spoke: Spoke) {
        match spoke {
            Spoke::Sound { voice, samples } => {
                if let Some(text) = self.texts.get(&voice) {
                    let sound = VoiceSpoke {
                        voice: text.id.clone(),
                        data: samples,
                    };
                    world.tell([text.conn], VoiceSpokeNote::NAME, &sound);
                }
            }
            Spoke::Over { voice, why } => {
                if let Some(text) = self.take_text(world, voice) {
                    over(world, text, why);
                }
            }
        }
    }
}

/// What speaks is let go of.
pub(super) fn let_go(world: &mut World) {
    ask(world, [VoiceCall::Say(SayOrder::LetGo)]);
    world.log(Log::new(Level::Info, "voice.speaker_let_go"));
}

/// Tells who asked that a text is over.
fn over(world: &mut World, text: Text, why: Option<VoiceEnd>) {
    if let Some(why) = why {
        let line = Log::new(Level::Warn, "voice.not_said").with("voice", text.id.as_str());
        world.log(line.with("why", format!("{why:?}")));
    }
    let spoken = VoiceSpoken {
        voice: text.id,
        why: why.map(Open::Known),
    };
    world.tell([text.conn], VoiceSpokenNote::NAME, &spoken);
}
