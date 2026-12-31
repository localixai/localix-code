//! Who speaks: a voice from its start to its final words. Every end of a voice goes one way
//! ([`Voice::end`]): its connection is told why, a finish that waits is refused with the same, and
//! once nobody speaks the models' last minute in memory begins.

use std::time::Duration;

use localixd_contracts::access::{Capability, Decision, RefusalReason};
use localixd_contracts::ext::Bare;
use localixd_contracts::ext::notifications::{Notify as _, VoiceEndedNote, VoiceHeardNote};
use localixd_contracts::ext::voice::{
    VOICE_MOST_MS, VOICE_SAMPLES_A_SECOND, VOICE_SOUND_BYTES, VoiceAudio, VoiceEnd, VoiceEnded,
    VoiceFinishResult, VoiceHeard, VoiceSource, VoiceStartParams, VoiceStartResult,
};
use localixd_contracts::hearing::{Asked, Order, Said};
use localixd_contracts::ids::VoiceId;
use localixd_contracts::wire::Open;

use super::said::refused;
use super::saying::let_go;
use super::{Due, KEPT_MS, LAST_MS, VOICES, Voice, ask};
use crate::access::refusal;
use crate::io::VoiceCall;
use crate::machine::{self, Caller};
use crate::{ConnId, Level, Log, World};

/// The most sound one voice brings: what its ten minutes hold.
const MOST_BYTES: u64 = VOICE_MOST_MS / 1000 * VOICE_SAMPLES_A_SECOND * 2;

/// A voice being heard.
#[derive(Debug)]
pub(super) struct Speaking {
    id: VoiceId,
    conn: ConnId,
    source: VoiceSource,
    /// The bytes of sound it brought.
    brought: u64,
    /// Who waits for its final words.
    finishing: Option<Caller>,
}

impl Voice {
    /// Begins a voice.
    pub(super) fn start(&mut self, world: &mut World, from: Caller, asked: VoiceStartParams) {
        let machine = asked.source == VoiceSource::Machine;
        if machine && !world.at_this_machine(from.conn) {
            let refused = refusal(RefusalReason::NotHere, Some(Capability::SessionsPrompt));
            return world.answer(from.conn, from.req, Err(refused));
        }
        let Some(languages) = self.shelf.spoken() else {
            let why = refused("no language is ready to be spoken here");
            return world.answer(from.conn, from.req, Err(why));
        };
        let full = if self.voices.values().any(|voice| voice.conn == from.conn) {
            Some("this connection speaks already")
        } else {
            (self.voices.len() >= VOICES).then_some("too many voices are heard at once")
        };
        if let Some(why) = full {
            return world.answer(from.conn, from.req, Err(refused(why)));
        }
        world.disarm(&machine::Due::Voice(Due::Idle));
        let number = self.number();
        let id = VoiceId::new(format!("v-{:016x}", world.random()));
        let hear = Asked {
            voice: number,
            source: asked.source,
            languages,
            phrases: asked.phrases.unwrap_or_default(),
        };
        order(world, Order::Start(hear));
        arm(world, VOICE_MOST_MS, Due::Long(number));
        world.log(Log::new(Level::Info, "voice.started").with("voice", id.as_str()));
        let started = VoiceStartResult {
            voice: id.clone(),
            meta: None,
        };
        self.voices.insert(
            number,
            Speaking {
                id,
                conn: from.conn,
                source: asked.source,
                brought: 0,
                finishing: None,
            },
        );
        world.answer_with(from.conn, from.req, &started);
    }

    /// The number of the voice `id`, of `conn` alone.
    fn of(&self, conn: ConnId, id: &VoiceId) -> Option<u32> {
        let mut voices = self.voices.iter();
        voices
            .find(|(_, voice)| voice.conn == conn && voice.id == *id)
            .map(|(number, _)| *number)
    }

    /// The next sound of a voice, given on as it is. Sound for a voice that is over or
    /// another's, that is no whole samples or that the machine records itself is passed by.
    pub(super) fn sound(&mut self, world: &mut World, conn: ConnId, audio: VoiceAudio) {
        let Some(number) = self.of(conn, &audio.voice) else {
            return;
        };
        let bytes = audio.data.as_bytes().len();
        let whole = bytes.is_multiple_of(2) && bytes <= VOICE_SOUND_BYTES;
        let Some(voice) = (self.voices.get_mut(&number))
            .filter(|voice| voice.finishing.is_none() && voice.source == VoiceSource::Client)
        else {
            return;
        };
        if !whole {
            let line = Log::new(Level::Warn, "voice.sound_refused").with("bytes", bytes);
            return world.log(line);
        }
        let more = u64::try_from(bytes).unwrap_or(u64::MAX);
        voice.brought = voice.brought.saturating_add(more);
        if voice.brought > MOST_BYTES {
            return self.stop(world, number, VoiceEnd::TooLong);
        }
        let sound = Order::Sound {
            voice: number,
            samples: audio.data,
        };
        order(world, sound);
    }

    /// Ends a voice and waits for its final words.
    pub(super) fn finish(&mut self, world: &mut World, from: Caller, id: &VoiceId) {
        let number = self.of(from.conn, id);
        let voice = number.and_then(|number| Some((number, self.voices.get_mut(&number)?)));
        let Some((number, voice)) = voice.filter(|(_, voice)| voice.finishing.is_none()) else {
            return world.answer(from.conn, from.req, Err(refused("the voice is over")));
        };
        voice.finishing = Some(from);
        order(world, Order::Finish(number));
        world.disarm(&machine::Due::Voice(Due::Long(number)));
        arm(world, LAST_MS, Due::Last(number));
    }

    /// Forgets a voice; one that is over is no error.
    pub(super) fn cancel(&mut self, world: &mut World, from: Caller, id: &VoiceId) {
        if let Some(number) = self.of(from.conn, id) {
            self.forget(world, number);
        }
        world.answer_with(from.conn, from.req, &Bare::default());
    }

    /// A connection left: its voice is heard no further.
    pub(super) fn left(&mut self, world: &mut World, conn: ConnId) {
        let its = self.voices.iter().find(|(_, voice)| voice.conn == conn);
        if let Some(number) = its.map(|(number, _)| *number) {
            self.forget(world, number);
        }
    }

    /// The grants changed: a voice whose device may no longer write to an agent ends (S1).
    pub(crate) fn regranted(&mut self, world: &mut World) {
        let refused = |voice: &Speaking| {
            let peer = world.peers().get(voice.conn);
            peer.is_none_or(|peer| {
                peer.grant().decisions.of(Capability::SessionsPrompt) == Decision::Deny
            })
        };
        let over: Vec<u32> = (self.voices.iter())
            .filter(|(_, voice)| refused(voice))
            .map(|(number, _)| *number)
            .collect();
        for number in over {
            self.stop(world, number, VoiceEnd::Broken);
        }
        self.regranted_texts(world);
    }

    /// What was said of a voice; of one that was let go, it is nobody's.
    pub(super) fn said(&mut self, world: &mut World, said: Said) {
        match said {
            Said::Heard {
                voice,
                settled,
                open,
                level,
                language,
                done,
            } => {
                if let Some(voice) = self.voices.get(&voice) {
                    let heard = VoiceHeard {
                        voice: voice.id.clone(),
                        settled,
                        open,
                        level,
                        language,
                        done,
                    };
                    world.tell([voice.conn], VoiceHeardNote::NAME, &heard);
                }
            }
            Said::Finished {
                voice: number,
                text,
                language,
            } => match self.voices.get(&number).map(|voice| voice.finishing) {
                Some(Some(from)) => {
                    let finished = VoiceFinishResult {
                        text,
                        language,
                        meta: None,
                    };
                    world.answer_with(from.conn, from.req, &finished);
                    self.take(world, number);
                }
                // Final words nobody asked for: there is nothing more to wait for.
                Some(None) => self.end(world, number, VoiceEnd::Broken),
                None => {}
            },
            Said::Ended { voice, why } => self.end(world, voice, why),
        }
    }

    /// A moment came.
    pub(super) fn came_due(&mut self, world: &mut World, due: Due) {
        match due {
            Due::Idle => {
                order(world, Order::LetGo);
                world.log(Log::new(Level::Info, "voice.models_let_go"));
            }
            Due::Silent => let_go(world),
            Due::Long(number) => self.stop(world, number, VoiceEnd::TooLong),
            Due::Last(number) => self.stop(world, number, VoiceEnd::Broken),
        }
    }

    /// Ends a voice that is heard still, and tells why.
    fn stop(&mut self, world: &mut World, number: u32, why: VoiceEnd) {
        if self.voices.contains_key(&number) {
            order(world, Order::Cancel(number));
            self.end(world, number, why);
        }
    }

    /// Ends a voice at its client's own word, or as the client left: nobody is told why.
    fn forget(&mut self, world: &mut World, number: u32) {
        order(world, Order::Cancel(number));
        if let Some(from) = self.take(world, number).and_then(|voice| voice.finishing) {
            world.answer(from.conn, from.req, Err(refused("the voice was cancelled")));
        }
    }

    /// Ends a voice that is heard no more: its connection is told why, a finish that waits refused.
    fn end(&mut self, world: &mut World, number: u32, why: VoiceEnd) {
        let Some(voice) = self.take(world, number) else {
            return;
        };
        let line = Log::new(Level::Info, "voice.ended").with("voice", voice.id.as_str());
        world.log(line.with("why", format!("{why:?}")));
        let ended = VoiceEnded {
            voice: voice.id,
            why: Open::Known(why),
        };
        world.tell([voice.conn], VoiceEndedNote::NAME, &ended);
        if let Some(from) = voice.finishing {
            world.answer(
                from.conn,
                from.req,
                Err(refused("the voice ended by itself")),
            );
        }
    }

    /// Takes a voice out; the models' last minute begins with the last of them.
    fn take(&mut self, world: &mut World, number: u32) -> Option<Speaking> {
        let voice = self.voices.remove(&number)?;
        world.disarm(&machine::Due::Voice(Due::Long(number)));
        world.disarm(&machine::Due::Voice(Due::Last(number)));
        if self.voices.is_empty() {
            arm(world, KEPT_MS, Due::Idle);
        }
        Some(voice)
    }
}

fn order(world: &mut World, order: Order) {
    ask(world, [VoiceCall::Hear(order)]);
}

pub(super) fn arm(world: &mut World, after_ms: u64, due: Due) {
    let at = world.now().after(Duration::from_millis(after_ms));
    world.arm(at, machine::Due::Voice(due));
}
