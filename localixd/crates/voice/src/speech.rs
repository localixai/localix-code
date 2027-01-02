//! Where in a voice somebody speaks, told as its sound comes: each piece of it is listened to once,
//! whatever came before.

use crate::pauses::{CHUNK, Heard, Pauses};

/// Speech begins above this likelihood and goes on until it is at or below the lower one.
const BEGINS: f32 = 0.5;
const GOES_ON: f32 = 0.35;
/// Silence that ends a stretch.
const APART: usize = 1_600;
/// A stretch shorter than this is a click or a cough.
const LEAST: usize = 4_000;
/// What is kept on each side of a stretch, for the edges of its words.
const EDGE: usize = 3_200;

/// The stretches of speech in a sound that grows at its end and may lose its beginning. Every place
/// is counted in samples from where the sound begins now.
#[derive(Default)]
struct Stretches {
    /// How much of the sound was listened to.
    at: usize,
    /// Where the stretch that goes on now began, and where it went quiet.
    begun: Option<usize>,
    quiet: Option<usize>,
    /// Those that are over, in order.
    over: Vec<(usize, usize)>,
    /// Where those began that were over too soon to be speech, though one may be a word.
    brief: Vec<usize>,
}

impl Stretches {
    /// The next chunk is speech as likely as `likely`.
    fn chunk(&mut self, likely: f32) {
        let from = self.at;
        self.at += CHUNK;
        let Some(begun) = self.begun else {
            if likely > BEGINS {
                (self.begun, self.quiet) = (Some(from), None);
            }
            return;
        };
        if likely > GOES_ON {
            self.quiet = None;
            return;
        }
        let quiet = *self.quiet.get_or_insert(from);
        if self.at - quiet >= APART {
            match long(begun, quiet) {
                Some(stretch) => self.over.push(stretch),
                None => self.brief.push(begun),
            }
            (self.begun, self.quiet) = (None, None);
        }
    }

    /// The stretches in a sound of `len` samples, each with its edges, two that meet as one.
    fn all(&self, len: usize) -> Vec<(usize, usize)> {
        let now = self.begun.map(|from| (from, self.quiet.unwrap_or(self.at)));
        let now = now.and_then(|(from, to)| long(from, to));
        let mut all: Vec<(usize, usize)> = Vec::new();
        for (from, to) in self.over.iter().copied().chain(now) {
            let (from, to) = (from.saturating_sub(EDGE), (to + EDGE).min(len));
            match all.last_mut() {
                Some(last) if from <= last.1 => last.1 = last.1.max(to),
                Some(_) | None => all.push((from, to)),
            }
        }
        all
    }

    /// The sound loses `gone` samples of its beginning and has `more` put before what is left.
    fn moved(&mut self, gone: usize, more: usize) {
        let place = |place: usize| place.saturating_sub(gone) + more;
        self.at = place(self.at);
        self.begun = self.begun.map(place);
        self.quiet = self.quiet.map(place);
        self.over.retain(|(_, to)| *to > gone);
        for (from, to) in &mut self.over {
            (*from, *to) = (place(*from), place(*to));
        }
        self.brief.retain(|from| *from >= gone);
        for from in &mut self.brief {
            *from = place(*from);
        }
    }
}

/// A stretch, where it is long enough to be one.
fn long(from: usize, to: usize) -> Option<(usize, usize)> {
    (to - from >= LEAST).then_some((from, to))
}

/// What listens to one voice for speech.
#[derive(Default)]
pub(crate) struct Speech {
    state: Heard,
    /// Sound that is no whole chunk yet.
    rest: Vec<f32>,
    stretches: Stretches,
}

impl Speech {
    /// Listens to what the sound grew by.
    pub(crate) fn hear(&mut self, pauses: &Pauses, sound: &[f32]) {
        self.rest.extend_from_slice(sound);
        let (chunks, _) = self.rest.as_chunks::<CHUNK>();
        for chunk in chunks {
            self.stretches.chunk(pauses.speech(&mut self.state, chunk));
        }
        let heard = chunks.len() * CHUNK;
        self.rest.drain(..heard);
    }

    /// The sound's beginning changed: `gone` samples of it went, and `more` came before the rest.
    pub(crate) fn moved(&mut self, gone: usize, more: usize) {
        self.stretches.moved(gone, more);
    }

    /// How many samples of a sound of `len` are speech.
    pub(crate) fn len(&self, len: usize) -> usize {
        let all = self.stretches.all(len);
        all.iter().map(|(from, to)| to - from).sum()
    }

    /// From where the first speech in a sound of `len` begins to where the last ends; none, there is none.
    pub(crate) fn span(&self, len: usize) -> Option<(usize, usize)> {
        let all = self.stretches.all(len);
        Some((all.first()?.0, all.last()?.1))
    }

    /// Where the first sound began that was like speech and over too soon to be taken for it, its edge with it.
    pub(crate) fn brief(&self) -> Option<usize> {
        let first = self.stretches.brief.first();
        first.map(|from| from.saturating_sub(EDGE))
    }

    /// The next chunk of a test's sound is speech as likely as `likely`.
    #[cfg(test)]
    pub(crate) fn told(&mut self, likely: f32) {
        self.stretches.chunk(likely);
    }

    /// The speech of `sound` alone, end to end.
    pub(crate) fn of(&self, sound: &[f32]) -> Vec<f32> {
        let all = self.stretches.all(sound.len()).into_iter();
        all.filter_map(|(from, to)| sound.get(from..to))
            .flatten()
            .copied()
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::*;

    /// Chunks of speech and of silence by turns.
    fn told(turns: &[usize]) -> Stretches {
        let mut stretches = Stretches::default();
        for (turn, chunks) in turns.iter().enumerate() {
            let likely = if turn % 2 == 0 { 0.9 } else { 0.1 };
            (0..*chunks).for_each(|_| stretches.chunk(likely));
        }
        stretches
    }

    #[test]
    fn a_click_is_no_speech_and_a_breath_does_not_part_it() {
        let whole = |chunks: usize| chunks * CHUNK;
        assert_eq!(told(&[7, 40]).all(whole(47)), []);
        let word = told(&[0, 20, 10, 3, 10, 20]).all(whole(63));
        assert_eq!(word, [(whole(20) - EDGE, whole(43) + EDGE)]);
        let two = told(&[0, 20, 10, 30, 10]).all(whole(70));
        let second = (whole(60) - EDGE, whole(70));
        assert_eq!(two, [(whole(20) - EDGE, whole(30) + EDGE), second]);
        // Where a click began is known, for it may have been a word.
        let mut clicks = told(&[0, 9, 4, 20, 10, 20, 7, 20]);
        assert_eq!(clicks.brief, [whole(9), whole(63)]);
        clicks.moved(whole(10), 5);
        assert_eq!(clicks.brief, [whole(53) + 5]);
    }

    #[test]
    fn a_sound_that_loses_its_beginning_keeps_the_speech_that_is_left() {
        let mut stretches = told(&[10, 40, 10, 10]);
        let len = 70 * CHUNK;
        let second = stretches.all(len).pop().unwrap();
        let gone = 30 * CHUNK;
        stretches.moved(gone, 100);
        let left = (second.0 - gone + 100, second.1 - gone + 100);
        assert_eq!(stretches.all(len - gone + 100), [left]);
        // What comes after comes where the sound ends now.
        (0..40).for_each(|chunk| stretches.chunk(if chunk < 20 { 0.1 } else { 0.9 }));
        let next = (
            len - gone + 100 + 20 * CHUNK - EDGE,
            len - gone + 100 + 40 * CHUNK,
        );
        assert_eq!(stretches.all(next.1), [left, next]);
    }

    /// However it was cut, a sound has the stretches it has when it is heard at once.
    #[test]
    fn a_sound_heard_in_pieces_has_the_stretches_of_the_whole() {
        let files = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/voice-files");
        let Ok(pauses) = std::fs::read(files.join("silero_vad.onnx")) else {
            eprintln!("left out: no models here (scripts/voice-files brings them)");
            return;
        };
        let pauses = Pauses::read(&pauses).unwrap();
        let silence = || vec![0.0; 12_345];
        let words = ["da", "yes", "ru", "no", "en"].map(|name| {
            let sound = std::fs::read(files.join(format!("{name}.pcm"))).unwrap();
            [crate::voices::samples(&sound), silence()].concat()
        });
        let sound = [silence(), words.concat()].concat();
        let (mut speech, mut whole) = (Speech::default(), Speech::default());
        whole.hear(&pauses, &sound);
        let (mut at, mut size) = (0, 1);
        while at < sound.len() {
            let to = (at + size).min(sound.len());
            speech.hear(&pauses, &sound[at..to]);
            (at, size) = (to, size * 7 % 40_009);
        }
        let stretches = whole.stretches.all(sound.len());
        assert_eq!(speech.stretches.all(sound.len()), stretches);
        // Two short words are one stretch or two, and each sentence has its own pauses; all the silences between are none.
        assert!((4..12).contains(&stretches.len()), "{stretches:?}");
        assert!(speech.len(sound.len()) < sound.len() - 3 * 12_345);
        assert_eq!(speech.of(&sound), whole.of(&sound));
    }
}
