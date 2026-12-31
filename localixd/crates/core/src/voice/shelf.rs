//! What there is to speak with: the files every pack needs, the packs of languages and those the
//! person speaks, as one small model with no clock and nobody to tell. Every change answers what
//! the shell is to do for it.
//!
//! The shared files are brought with the first pack and stay; they are brought no further once no
//! pack is here or coming that would need them. A language is the person's only while a pack that is here
//! has it, so removing a pack takes away the ones no other has. It is told and heard only while the
//! shared files are here as well ([`Shelf::ready`]), and is kept chosen until they are.

use localixd_contracts::ext::speech::{VoiceModel, VoiceSpeech};
use localixd_contracts::ext::voice::{
    LanguageCode, VoiceFault, VoiceLanguage, VoicePack, VoicePackId, VoiceStand,
};
use localixd_contracts::hearing::{Order, Spoken};
use localixd_contracts::wire::{Count, Open};

use crate::io::{VoiceCall, VoiceFound, VoiceItem, VoicePiece};

/// Why a call cannot be done: its params name what is not here.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Unknown {
    /// No such pack.
    Pack,
    /// A language the pack does not have, or no pack that is here has.
    Language,
}

/// Where an item stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum At {
    Absent,
    Coming { job: u32, got: u64, size: u64 },
    Ready,
    Failed(VoiceFault),
}

impl At {
    const fn found(here: bool) -> Self {
        if here { Self::Ready } else { Self::Absent }
    }

    /// Whether it is here or on its way.
    const fn wanted(self) -> bool {
        matches!(self, Self::Ready | Self::Coming { .. })
    }

    fn is_job(self, number: u32) -> bool {
        matches!(self, Self::Coming { job, .. } if job == number)
    }

    fn told(self) -> VoiceStand {
        match self {
            Self::Absent => VoiceStand::Absent,
            Self::Coming { got, size, .. } => VoiceStand::Coming {
                got: Count::capped(got.min(size)),
                size: Count::capped(size),
            },
            Self::Ready => VoiceStand::Ready,
            Self::Failed(why) => VoiceStand::Failed {
                why: Open::Known(why),
            },
        }
    }
}

#[derive(Debug)]
struct Pack {
    id: VoicePackId,
    languages: Vec<VoiceLanguage>,
    size: u64,
    at: At,
    /// The languages to turn on once it is here.
    wanted: Vec<LanguageCode>,
}

impl Pack {
    fn has(&self, code: &LanguageCode) -> bool {
        self.languages.iter().any(|language| language.code == *code)
    }
}

/// The files every pack needs: what is left of them to bring, and where they stand.
#[derive(Debug)]
struct Shared {
    size: u64,
    at: At,
}

/// Everything there is to speak with.
#[derive(Debug, Default)]
pub(super) struct Shelf {
    /// None: this daemon was built without hearing.
    shared: Option<Shared>,
    packs: Vec<Pack>,
    languages: Vec<LanguageCode>,
    /// What the machine speaks with, all its bytes; none, this daemon was built without speaking.
    speech: Option<Speech>,
    /// What the packs are of.
    hears: Option<VoiceModel>,
}

/// What the machine speaks with.
#[derive(Debug)]
struct Speech {
    size: u64,
    at: At,
    languages: Vec<LanguageCode>,
    model: Option<VoiceModel>,
}

/// Adds the codes `to` does not have yet; whether it had not all of them.
fn join(to: &mut Vec<LanguageCode>, codes: impl IntoIterator<Item = LanguageCode>) -> bool {
    let before = to.len();
    for code in codes {
        if !to.contains(&code) {
            to.push(code);
        }
    }
    to.len() != before
}

impl Shelf {
    /// What the shell found, a chosen language no pack here has left out.
    pub(super) fn new(found: VoiceFound) -> Self {
        let shared = found.shared.map(|piece| match piece {
            VoicePiece::Here => (0, At::Ready),
            VoicePiece::Away { size } => (size, At::Absent),
        });
        let packs = found.packs.into_iter().map(|pack| Pack {
            id: pack.id,
            languages: pack.languages,
            size: pack.size,
            at: At::found(pack.here),
            wanted: Vec::new(),
        });
        let mut shelf = Self {
            shared: shared.map(|(size, at)| Shared { size, at }),
            packs: packs.collect(),
            languages: Vec::new(),
            speech: found.speech.map(|speech| Speech {
                size: speech.size,
                at: At::found(speech.here),
                languages: speech.languages,
                model: speech.model,
            }),
            hears: found.hears,
        };
        let mut chosen = found.languages;
        chosen.retain(|code| shelf.is_here(code));
        join(&mut shelf.languages, chosen);
        shelf
    }

    /// Whether a pack that is here has the language.
    fn is_here(&self, code: &LanguageCode) -> bool {
        let mut here = self.packs.iter().filter(|pack| pack.at == At::Ready);
        here.any(|pack| pack.has(code))
    }

    /// Brings a pack, and the shared files where they are not here, and turns `codes` on once the
    /// pack is. A daemon built without hearing brings nothing: the state says so.
    pub(super) fn add(
        &mut self,
        id: &VoicePackId,
        codes: Vec<LanguageCode>,
        mut number: impl FnMut() -> u32,
    ) -> Result<Vec<VoiceCall>, Unknown> {
        let pack = self.packs.iter_mut().find(|pack| pack.id == *id);
        let pack = pack.ok_or(Unknown::Pack)?;
        if !codes.iter().all(|code| pack.has(code)) {
            return Err(Unknown::Language);
        }
        let Some(shared) = &mut self.shared else {
            return Ok(Vec::new());
        };
        let mut bring = |at: &mut At, size: u64, item: VoiceItem| {
            let job = number();
            *at = At::Coming { job, got: 0, size };
            VoiceCall::Bring { job, item }
        };
        let mut calls = Vec::new();
        if !shared.at.wanted() {
            calls.push(bring(&mut shared.at, shared.size, VoiceItem::Shared));
        }
        match pack.at {
            At::Ready => {
                calls.extend(join(&mut self.languages, codes).then(|| self.keep()));
                return Ok(calls);
            }
            At::Coming { .. } => {}
            At::Absent | At::Failed(_) => {
                pack.wanted.clear();
                calls.push(bring(&mut pack.at, pack.size, VoiceItem::Pack(id.clone())));
            }
        }
        join(&mut pack.wanted, codes);
        Ok(calls)
    }

    /// Deletes a pack, or brings it no further. One that was here goes from the memory too: a voice
    /// heard still keeps what it hears with, and the next reads what is left again.
    pub(super) fn remove(&mut self, id: &VoicePackId) -> Result<Vec<VoiceCall>, Unknown> {
        let pack = self.packs.iter_mut().find(|pack| pack.id == *id);
        let pack = pack.ok_or(Unknown::Pack)?;
        pack.wanted.clear();
        let was = std::mem::replace(&mut pack.at, At::Absent);
        let mut calls = Vec::new();
        if was != At::Absent {
            calls.push(VoiceCall::Drop(VoiceItem::Pack(id.clone())));
        }
        if was == At::Ready {
            calls.push(VoiceCall::Hear(Order::LetGo));
        }
        let mut chosen = std::mem::take(&mut self.languages);
        let before = chosen.len();
        chosen.retain(|code| self.is_here(code));
        self.languages = chosen;
        if self.languages.len() != before {
            calls.push(self.keep());
        }
        let needed = self.packs.iter().any(|pack| pack.at.wanted());
        if let Some(shared) = &mut self.shared
            && matches!(shared.at, At::Coming { .. })
            && !needed
        {
            shared.at = At::Absent;
            calls.push(VoiceCall::Drop(VoiceItem::Shared));
        }
        Ok(calls)
    }

    /// Sets the languages the person speaks.
    pub(super) fn choose(&mut self, codes: Vec<LanguageCode>) -> Result<Vec<VoiceCall>, Unknown> {
        if !codes.iter().all(|code| self.is_here(code)) {
            return Err(Unknown::Language);
        }
        let mut chosen = Vec::new();
        join(&mut chosen, codes);
        if chosen == self.languages {
            return Ok(Vec::new());
        }
        self.languages = chosen;
        Ok(vec![self.keep()])
    }

    /// Brings what the machine speaks with, or deletes it. A daemon built without speaking brings
    /// nothing: the state says so.
    pub(super) fn speak(&mut self, on: bool, number: impl FnOnce() -> u32) -> Vec<VoiceCall> {
        let Some(speech) = &mut self.speech else {
            return Vec::new();
        };
        if on == speech.at.wanted() {
            return Vec::new();
        }
        if on {
            let job = number();
            speech.at = At::Coming {
                job,
                got: 0,
                size: speech.size,
            };
            let item = VoiceItem::Speech;
            return vec![VoiceCall::Bring { job, item }];
        }
        let was = std::mem::replace(&mut speech.at, At::Absent);
        (was != At::Absent)
            .then_some(VoiceCall::Drop(VoiceItem::Speech))
            .into_iter()
            .collect()
    }

    /// Whether a text can be said here.
    pub(super) fn speaks(&self) -> bool {
        (self.speech.as_ref()).is_some_and(|speech| speech.at == At::Ready)
    }

    /// What the machine speaks with, as a client is told of it.
    pub(super) fn speech(&self) -> Option<VoiceSpeech> {
        self.speech.as_ref().map(|speech| VoiceSpeech {
            size: Count::capped(speech.size),
            state: speech.at.told().into(),
            languages: speech.languages.clone(),
            model: speech.model.clone(),
        })
    }

    /// What the packs are of.
    pub(super) const fn hears(&self) -> Option<&VoiceModel> {
        self.hears.as_ref()
    }

    fn keep(&self) -> VoiceCall {
        VoiceCall::Keep(self.languages.clone())
    }

    /// Where the item of a bring stands; none for a bring that was let go.
    fn of_job(&mut self, job: u32) -> Option<&mut At> {
        let packs = self.packs.iter_mut().map(|pack| &mut pack.at);
        let shared = self.shared.iter_mut().map(|shared| &mut shared.at);
        let speech = self.speech.iter_mut().map(|speech| &mut speech.at);
        packs.chain(shared).chain(speech).find(|at| at.is_job(job))
    }

    /// Bytes of a bring came; whether that is news.
    pub(super) fn coming(&mut self, job: u32, got: u64, size: u64) -> bool {
        let now = At::Coming { job, got, size };
        self.of_job(job)
            .is_some_and(|at| std::mem::replace(at, now) != now)
    }

    /// A bring is over, well or not; none for one that was let go.
    pub(super) fn over(
        &mut self,
        job: u32,
        ended: Result<(), VoiceFault>,
    ) -> Option<Vec<VoiceCall>> {
        *self.of_job(job)? = ended.map_or_else(At::Failed, |()| At::Ready);
        let mut chosen = false;
        for pack in self.packs.iter_mut().filter(|pack| pack.at == At::Ready) {
            chosen |= join(&mut self.languages, std::mem::take(&mut pack.wanted));
        }
        Some(chosen.then(|| self.keep()).into_iter().collect())
    }

    /// What may be spoken now, each language by the pack that has the most of the chosen ones (the
    /// first of such in the list), so as few files are read as can be; none while the shared files
    /// or every language is away.
    pub(super) fn spoken(&self) -> Option<Vec<Spoken>> {
        let chosen = |pack: &Pack| self.languages.iter().filter(|code| pack.has(code)).count();
        let spoken: Vec<Spoken> = (self.languages.iter())
            .filter_map(|code| {
                let here = self.packs.iter().rev();
                let here = here.filter(|pack| pack.at == At::Ready && pack.has(code));
                // The last of the greatest is the first in the list's order.
                let pack = here.max_by_key(|pack| chosen(pack))?;
                Some(Spoken {
                    code: code.clone(),
                    file: format!("{}.tzf", pack.id),
                })
            })
            .collect();
        (self.ready() && !spoken.is_empty()).then_some(spoken)
    }

    /// Whether the files every pack needs are here, without which no language is heard.
    fn ready(&self) -> bool {
        (self.shared.as_ref()).is_some_and(|shared| shared.at == At::Ready)
    }

    /// Whether this daemon hears at all.
    pub(super) const fn supported(&self) -> bool {
        self.shared.is_some()
    }

    /// The shared files as a client is told of them.
    pub(super) fn shared(&self) -> VoiceStand {
        let none = At::Failed(VoiceFault::Unsupported);
        (self.shared.as_ref())
            .map_or(none, |shared| shared.at)
            .told()
    }

    /// The packs as a client is told of them.
    pub(super) fn packs(&self) -> Vec<VoicePack> {
        let told = self.packs.iter().map(|pack| VoicePack {
            id: pack.id.clone(),
            languages: pack.languages.clone(),
            size: Count::capped(pack.size),
            state: pack.at.told().into(),
        });
        told.collect()
    }

    /// The languages the person speaks, where they can be heard.
    pub(super) fn languages(&self) -> &[LanguageCode] {
        if self.ready() { &self.languages } else { &[] }
    }
}
