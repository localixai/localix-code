//! One voice from its first sound to its final words. A talk is heard in one language, so the
//! start is held until enough speech tells which, or until a pause ends a short one; it is asked once
//! more a little later, and a start heard in the wrong one is heard again from its beginning.

use std::sync::mpsc::Receiver;
use std::sync::{Arc, OnceLock};

use localixd_contracts::ext::voice::{VoiceEnd, VoicePhrase, VoiceSource};
use localixd_contracts::hearing::{Asked, Said, Spoken};
use localixd_contracts::wire::Share;

use crate::fault::Fell;
use crate::models::Leased;
use crate::start::{Answered, HELD, SECOND, Start};
use crate::talk::Talk;

/// Speech enough to name the language at first, and to be sure of it.
const FIRST: usize = SECOND;
const SURE: usize = 3 * SECOND;
/// Another language has to be this likely to take the first one's place.
const CLEARLY: f32 = 0.6;

/// What reaches a voice, in order.
pub(crate) enum Part {
    /// More sound, 16 kHz.
    Sound(Vec<f32>),
    /// Say the final words.
    Finish,
}

/// Whether a voice is to be heard no further, whatever still waits for it. Said once: who says it
/// after is not heard.
#[derive(Clone, Default)]
pub(crate) struct Over(Arc<OnceLock<Option<VoiceEnd>>>);

impl Over {
    /// Nobody wants to hear of it any more.
    pub(crate) fn forget(&self) {
        self.0.get_or_init(|| None);
    }

    /// It cannot go on.
    pub(crate) fn fell(&self, why: VoiceEnd) {
        self.0.get_or_init(|| Some(why));
    }

    /// Whether nobody wants to hear of it any more.
    ///
    /// # Errors
    /// It cannot go on.
    pub(crate) fn forgotten(&self) -> Result<bool, Fell> {
        match self.0.get() {
            Some(Some(why)) => Err((*why).into()),
            Some(None) => Ok(true),
            None => Ok(false),
        }
    }
}

/// How a stretch of hearing came to its end.
enum End<'a> {
    /// Finished or forgotten: what there was to say is said.
    Over,
    /// The person speaks this one: hear the start in it, and all that follows.
    Speaks(Opening<'a>),
}

/// A voice's start in one language.
pub(crate) struct Opening<'a> {
    pub(crate) spoken: &'a Spoken,
    /// The talk that has the start already; none where it is to hear it yet.
    pub(crate) begun: Option<Box<Talk<'a>>>,
}

impl<'a> From<&'a Spoken> for Opening<'a> {
    fn from(spoken: &'a Spoken) -> Self {
        Self {
            spoken,
            begun: None,
        }
    }
}

/// A voice being heard, and everything it is heard by.
pub(crate) struct Voice<'a> {
    pub(crate) asked: &'a Asked,
    pub(crate) models: &'a Leased,
    pub(crate) parts: &'a Receiver<Part>,
    pub(crate) over: &'a Over,
    pub(crate) answered: &'a Answered,
    pub(crate) say: &'a dyn Fn(Said),
}

impl<'a> Voice<'a> {
    /// Hears it until it is finished or forgotten.
    ///
    /// # Errors
    /// Why it cannot go on.
    pub(crate) fn hear(&self) -> Result<(), Fell> {
        let sure = self.asked.languages.len() < 2;
        let recorded = self.asked.source == VoiceSource::Machine;
        let mut start = Start::new(sure, recorded, self.answered);
        let mut end = self.language(&mut start)?;
        while let End::Speaks(opening) = end {
            end = self.words(&mut start, opening)?;
        }
        Ok(())
    }

    /// The next part; none once nobody wants to hear more.
    fn next(&self) -> Result<Option<Part>, Fell> {
        let part = self.parts.recv().ok();
        let gone = self.over.forgotten()?;
        Ok(part.filter(|_| !gone))
    }

    /// Holds the sound until its language is known.
    fn language(&self, start: &mut Start) -> Result<End<'a>, Fell> {
        let first = self.asked.languages.first();
        let first = first.ok_or_else(|| Fell::broken("a voice in no language"))?;
        if start.sure {
            return Ok(End::Speaks(first.into()));
        }
        let listener = self.models.listener()?;
        while let Some(part) = self.next()? {
            match part {
                Part::Finish => start.finish()?,
                Part::Sound(sound) => {
                    start.hold(&sound)?;
                    start.listen(&listener.speech, &sound);
                    self.heard(None, level(&sound));
                }
            }
            let speech = start.spoken();
            let paused = start.paused();
            start.rest();
            if start.finishing || speech >= FIRST || paused {
                let likeliest = self.likeliest(&start.speech())?;
                let spoken = likeliest.map_or(first, |(spoken, _)| spoken);
                if speech >= FIRST {
                    return Ok(End::Speaks(spoken.into()));
                }
                start.short();
                if let Some(opening) = self.answers(start, spoken)? {
                    return Ok(End::Speaks(opening));
                }
                if self.over.forgotten()? {
                    return Ok(End::Over);
                }
                if start.finishing {
                    return Ok(self.finished(String::new(), spoken));
                }
                // A cough, a door: a word that comes after it may be in any language still.
                start.anew();
            }
        }
        Ok(End::Over)
    }

    /// Hears the start and all that follows in one language.
    fn words(&self, start: &mut Start, opening: Opening<'a>) -> Result<End<'a>, Fell> {
        let Opening { spoken, begun } = opening;
        let mut talk =
            begun.map_or_else(|| self.begin(spoken, &start.sound), |begun| Ok(*begun))?;
        self.heard(Some((&talk, spoken)), level(&start.sound));
        while !start.finishing {
            let sound = match self.next()? {
                None => return Ok(End::Over),
                Some(Part::Finish) => {
                    start.finish()?;
                    break;
                }
                Some(Part::Sound(sound)) => sound,
            };
            start.refused(&sound)?;
            // Words that stay are in the language they were heard in.
            if let Some(other) = self.other(start, &sound, spoken)?
                && talk.settled().is_empty()
            {
                return Ok(End::Speaks(other.into()));
            }
            talk.push(&sound);
            self.heard(Some((&talk, spoken)), level(&sound));
        }
        Ok(self.finished(talk.finish(), spoken))
    }

    /// Says the final words.
    fn finished(&self, text: String, spoken: &Spoken) -> End<'a> {
        let language = (!text.is_empty()).then(|| spoken.code.clone());
        (self.say)(Said::Finished {
            voice: self.asked.voice,
            text,
            language,
        });
        End::Over
    }

    /// A talk in `spoken` that has heard `sound`, told what is likely to be said.
    pub(crate) fn begin(&self, spoken: &Spoken, sound: &[f32]) -> Result<Talk<'a>, Fell> {
        let phrases = self.asked.phrases.iter().map(VoicePhrase::as_str);
        let phrases: Vec<&str> = phrases.collect();
        let pack = self.models.pack(spoken)?;
        let pauses = &self.models.listener()?.speech;
        let talk = Talk::new(pack, pauses, spoken, &phrases);
        let mut talk = talk.map_err(|error| Fell::broken(error.to_string()))?;
        talk.push(sound);
        Ok(talk)
    }

    /// Asked once more with three seconds of speech: the language, where it is clearly another.
    fn other(
        &self,
        start: &mut Start,
        sound: &[f32],
        now: &Spoken,
    ) -> Result<Option<&'a Spoken>, Fell> {
        if start.sure {
            return Ok(None);
        }
        start.sound.extend_from_slice(sound);
        start.listen(&self.models.listener()?.speech, sound);
        if start.spoken() < SURE && start.sound.len() < HELD {
            return Ok(None);
        }
        start.sure = true;
        let likeliest = self.likeliest(&start.speech())?;
        let other = likeliest.filter(|(spoken, share)| *spoken != now && *share >= CLEARLY);
        if other.is_none() {
            start.sound = Vec::new();
        }
        Ok(other.map(|(spoken, _)| spoken))
    }

    /// The language of those that may be spoken `speech` is likeliest in, and how likely.
    fn likeliest(&self, speech: &[f32]) -> Result<Option<(&'a Spoken, f32)>, Fell> {
        let languages = self.asked.languages.iter();
        let codes: Vec<&str> = languages.map(|spoken| spoken.code.as_str()).collect();
        let told = self.models.listener()?.languages.likeliest(speech, &codes);
        Ok(told.and_then(|(at, share)| Some((self.asked.languages.get(at)?, share))))
    }

    /// Says how far the words have come, of what is heard in a language by now.
    fn heard(&self, talk: Option<(&Talk<'_>, &Spoken)>, level: Share) {
        let words = talk.map(|(talk, _)| (talk.settled().to_owned(), talk.open()));
        let (settled, open) = words.unwrap_or_default();
        (self.say)(Said::Heard {
            voice: self.asked.voice,
            settled,
            open,
            level,
            language: talk.map(|(_, spoken)| spoken.code.clone()),
            done: talk
                .and_then(|(talk, _)| talk.done())
                .map(|done| Share::capped(done.into())),
        });
    }
}

/// How loud `sound` is, over the 50 dB a voice moves in.
fn level(sound: &[f32]) -> Share {
    let (sum, count) = sound.iter().fold((0.0, 0.0), |(sum, count), sample| {
        let sample = f64::from(*sample);
        (sum + sample * sample, count + 1.0_f64)
    });
    let mean: f64 = sum / count.max(1.0);
    Share::capped(mean.max(1e-10).log10().mul_add(10.0, 60.0) / 50.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_level_is_none_in_silence_and_grows_with_the_sound() {
        let of = |sample: f32| level(&[sample; 160]);
        assert_eq!(level(&[]), Share::capped(0.0));
        assert_eq!(of(0.0), Share::capped(0.0));
        assert_eq!(of(1.0), Share::capped(1.0));
        let tenth = of(0.1);
        assert!(tenth > Share::capped(0.79) && tenth < Share::capped(0.81));
    }
}
