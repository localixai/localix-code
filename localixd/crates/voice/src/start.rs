//! The sound a voice begins with, held until its language is known: how much of it is kept, when a
//! pause ends a short one, and whether the microphone gives any sound at all.

use std::sync::{Arc, OnceLock};

use localixd_contracts::ext::voice::VoiceEnd;

use crate::fault::Fell;
use crate::pauses::Pauses;
use crate::speech::Speech;

/// Samples in a second of what the models hear.
pub(crate) const SECOND: usize = 16_000;
/// Silence that ends a start too short for that: an answer is often one word.
const PAUSE: usize = 2 * SECOND / 5;
/// Silence a short start begins with.
const BEFORE: usize = SECOND / 2;
/// Sound held at most while nobody speaks: what is older than this is no start of a sentence.
pub(crate) const HELD: usize = 30 * SECOND;
/// Of a start nobody has spoken in, this much: who waits for a word for minutes looks through no more
/// sound for it each time.
const QUIET: usize = 2 * SECOND;
/// A microphone the system keeps silent gives exact zeros; a real one never does for this long.
const REFUSED: usize = SECOND;
/// It gives them too while the system asks the person, at the first use, whether we may have it: they
/// have this long to read that and answer.
const ASKED: usize = 30 * SECOND;

/// Whether the person has had their time to answer the system's question about the microphone: it gave
/// a sound once, or was silent for all of [`ASKED`]. One for every voice, for it is asked once.
#[derive(Clone, Default)]
pub(crate) struct Answered(Arc<OnceLock<()>>);

/// What a voice began with.
pub(crate) struct Start {
    /// Its sound, kept until the language is sure.
    pub(crate) sound: Vec<f32>,
    pub(crate) sure: bool,
    /// Nothing comes after it.
    pub(crate) finishing: bool,
    /// The speech in it.
    heard: Speech,
    /// The exact zeros this machine's microphone began with; none once it gave a sound, or for a
    /// voice its client records.
    zeros: Option<usize>,
    answered: Answered,
}

impl Start {
    /// `sure`: its language is known; `recorded`: by this machine's own microphone, whose permission
    /// stands as `answered` says.
    pub(crate) fn new(sure: bool, recorded: bool, answered: &Answered) -> Self {
        Self {
            sound: Vec::new(),
            sure,
            finishing: false,
            heard: Speech::default(),
            zeros: recorded.then_some(0),
            answered: answered.clone(),
        }
    }

    /// What was in it was no word: it begins again.
    pub(crate) fn anew(&mut self) {
        self.sound.clear();
        self.heard = Speech::default();
    }

    pub(crate) fn hold(&mut self, sound: &[f32]) -> Result<(), Fell> {
        self.refused(sound)?;
        self.sound.extend_from_slice(sound);
        self.lose(self.sound.len().saturating_sub(HELD));
        Ok(())
    }

    /// Lets go of the oldest `gone` samples.
    fn lose(&mut self, gone: usize) {
        self.sound.drain(..gone);
        self.heard.moved(gone, 0);
    }

    /// Listens for speech in what the sound grew by.
    pub(crate) fn listen(&mut self, pauses: &Pauses, sound: &[f32]) {
        self.heard.hear(pauses, sound);
    }

    /// How much of the sound is speech.
    pub(crate) fn spoken(&self) -> usize {
        self.heard.len(self.sound.len())
    }

    /// The speech alone.
    pub(crate) fn speech(&self) -> Vec<f32> {
        self.heard.of(&self.sound)
    }

    /// Nothing comes after what came.
    ///
    /// # Errors
    /// The microphone gave nothing at all, which is no silence of the person's.
    pub(crate) fn finish(&mut self) -> Result<(), Fell> {
        self.finishing = true;
        if self.zeros.is_some_and(|zeros| zeros >= REFUSED) {
            return Err(VoiceEnd::MicrophoneRefused.into());
        }
        Ok(())
    }

    /// Whether somebody has spoken and is silent now.
    pub(crate) fn paused(&self) -> bool {
        let len = self.sound.len();
        let spoke = self.heard.span(len);
        spoke.is_some_and(|(_, ended)| len >= ended + PAUSE)
    }

    /// Lets go of sound nobody has spoken in, but for what a word may have begun in, and for one that was too brief to be sure of.
    pub(crate) fn rest(&mut self) {
        let len = self.sound.len();
        if self.heard.span(len).is_none() {
            let word = self
                .heard
                .brief()
                .map_or(len, |from| from.saturating_sub(BEFORE));
            self.lose(len.saturating_sub(QUIET).min(word));
        }
    }

    /// Leaves of the silence before a short start as much as the recogniser needs to hear one word:
    /// with less it mostly hears nothing, and what is missing is added.
    pub(crate) fn short(&mut self) {
        // Where no speech was made out, a word too short for that may be anywhere in it.
        let spoke = self.heard.span(self.sound.len()).map(|(begins, _)| begins);
        let begins = spoke.or_else(|| self.heard.brief()).unwrap_or(0);
        let old = begins.saturating_sub(BEFORE);
        self.lose(old);
        let missing = BEFORE.saturating_sub(begins);
        self.heard.moved(0, missing);
        self.sound.splice(..0, std::iter::repeat_n(0.0, missing));
    }

    /// Fails where the system lets the microphone be opened and gives nothing of it.
    pub(crate) fn refused(&mut self, sound: &[f32]) -> Result<(), Fell> {
        let Some(zeros) = self.zeros else {
            return Ok(());
        };
        let zeros = zeros + sound.len();
        let silent = sound.iter().all(|sample| *sample == 0.0);
        self.zeros = silent.then_some(zeros);
        let answered = self.answered.0.get().is_some();
        let refused = silent && zeros >= if answered { REFUSED } else { ASKED };
        if refused || !silent {
            self.answered.0.get_or_init(|| ());
        }
        if refused {
            return Err(VoiceEnd::MicrophoneRefused.into());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pauses::CHUNK;

    fn refused(start: &mut Start, seconds: usize) -> Result<(), VoiceEnd> {
        let refused = start.refused(&vec![0.0; seconds * SECOND]);
        refused.map_err(|fell| fell.why)
    }

    #[test]
    fn a_microphone_that_gave_a_sound_once_is_refused_after_a_second_of_exact_zeros() {
        let answered = Answered::default();
        let mut quiet = Start::new(false, true, &answered);
        assert_eq!(quiet.refused(&[0.0, 1e-5]), Ok(()));
        let mut client = Start::new(false, false, &answered);
        for _ in 0..4 {
            assert_eq!(refused(&mut quiet, 1), Ok(()), "a quiet room");
            assert_eq!(refused(&mut client, 1), Ok(()), "its own silence");
        }
        let mut kept = Start::new(false, true, &answered);
        assert_eq!(refused(&mut kept, 1), Err(VoiceEnd::MicrophoneRefused));
    }

    /// The system asks at the first use, and what it opened is silent until the person has answered.
    #[test]
    fn a_microphone_is_waited_for_while_the_person_is_asked_and_once_alone() {
        let answered = Answered::default();
        let mut asked = Start::new(false, true, &answered);
        for _ in 0..29 {
            assert_eq!(refused(&mut asked, 1), Ok(()));
        }
        assert_eq!(asked.refused(&[0.1]), Ok(()), "they said yes");
        assert_eq!(asked.finish(), Ok(()));

        let answered = Answered::default();
        let mut never = Start::new(false, true, &answered);
        assert_eq!(refused(&mut never, 29), Ok(()));
        assert_eq!(refused(&mut never, 1), Err(VoiceEnd::MicrophoneRefused));
        let mut next = Start::new(false, true, &answered);
        assert_eq!(refused(&mut next, 1), Err(VoiceEnd::MicrophoneRefused));
    }

    /// Who lets the key go while the system still asks is told why nothing was heard.
    #[test]
    fn a_voice_finished_with_nothing_but_exact_zeros_is_refused() {
        let mut start = Start::new(false, true, &Answered::default());
        assert_eq!(refused(&mut start, 2), Ok(()));
        let why = start.finish().unwrap_err().why;
        assert_eq!(why, VoiceEnd::MicrophoneRefused);
        let mut client = Start::new(false, false, &Answered::default());
        assert_eq!(refused(&mut client, 2), Ok(()));
        assert_eq!(client.finish(), Ok(()));
    }

    /// More of a start, of which each chunk is as likely speech as `likely`, its samples `likely` too.
    fn more(start: &mut Start, chunks: usize, likely: f32) {
        start.hold(&vec![likely; chunks * CHUNK]).unwrap();
        (0..chunks).for_each(|_| start.heard.told(likely));
        start.rest();
    }

    /// Chunks in so much sound, no fewer.
    const fn chunks(samples: usize) -> usize {
        samples.div_ceil(CHUNK)
    }

    fn start() -> Start {
        Start::new(false, false, &Answered::default())
    }

    #[test]
    fn a_short_start_is_over_once_the_silence_after_it_is_a_pause() {
        let mut start = start();
        let mut paused = |samples, likely| {
            more(&mut start, chunks(samples), likely);
            start.paused()
        };
        assert!(!paused(5 * SECOND, 0.0), "nobody has spoken");
        assert!(!paused(SECOND / 2, 0.9));
        assert!(!paused(PAUSE, 0.0), "a word's edge is no silence yet");
        assert!(!paused(SECOND / 2, 0.9), "they go on");
        assert!(!paused(PAUSE, 0.0));
        assert!(paused(PAUSE, 0.0));
        start.short();
        let spoken = 2 * chunks(SECOND / 2) + 3 * chunks(PAUSE);
        assert!(
            start.sound[BEFORE + 3_200..][..SECOND / 2]
                .iter()
                .all(|one| *one > 0.0)
        );
        assert_eq!(start.sound.len(), BEFORE + 3_200 + spoken * CHUNK);
    }

    /// The detection makes out no speech shorter than a quarter of a second, and "no" may be one.
    #[test]
    fn a_word_too_short_to_be_made_out_is_kept_whatever_came_after_it() {
        for silence in 0..=20 {
            let mut start = start();
            more(&mut start, 80, 0.0);
            more(&mut start, 4, 0.9);
            (0..silence).for_each(|_| more(&mut start, 8, 0.0));
            assert!(!start.paused());
            start.short();
            let word = start.sound.iter().position(|one| *one > 0.0).unwrap();
            assert!(word >= BEFORE, "{silence}: {word}");
            let all = start.sound[word..].iter().filter(|one| **one > 0.0);
            assert_eq!(all.count(), 4 * CHUNK, "{silence}");
        }
    }

    /// A packet may hold a word and the silence after it: where it began is where it began, not where the packet ended.
    #[test]
    fn a_word_keeps_its_beginning_however_much_came_at_once() {
        for at_once in [1, 3, 32] {
            let mut start = start();
            let word = [[0.9; 8].as_slice(), &[0.0; 24]].concat();
            for packet in word.chunks(at_once) {
                let sound = packet.iter().flat_map(|likely| [*likely; CHUNK]);
                start.hold(&sound.collect::<Vec<_>>()).unwrap();
                for likely in packet {
                    start.heard.told(*likely);
                }
                start.rest();
            }
            start.short();
            let all = start.sound[BEFORE..].iter().take_while(|one| **one > 0.0);
            assert_eq!(all.count(), 8 * CHUNK, "{at_once}");
            assert_eq!(start.sound.len(), BEFORE + 32 * CHUNK);
        }
    }

    #[test]
    fn little_is_held_until_somebody_speaks_and_then_all_of_it() {
        let mut start = start();
        (0..20).for_each(|_| more(&mut start, 32, 0.0));
        assert_eq!(start.sound.len(), QUIET);
        (0..4).for_each(|_| more(&mut start, 32, 0.9));
        assert_eq!(start.sound.len(), QUIET + 4 * 32 * CHUNK);
    }
}
