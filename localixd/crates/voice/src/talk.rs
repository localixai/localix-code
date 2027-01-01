//! One voice in one language while it is still spoken. All of the sentence that is open is heard again every little while, for
//! the nets write best when they know what comes after a word; what they wrote may change until the sentence is over, and then
//! it stays. There is one way the words come, so nothing has to be put together from two.

use std::time::Instant;

use localixd_contracts::hearing::Spoken;

use crate::net::Damaged;
use crate::pauses::{CHUNK, Heard, Pauses};
use crate::search::{Hopes, Remembered, Search, Written};
use crate::spelling::{Language, Word, raised, words};

mod pack;
mod sentence;
mod shortened;
#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::print_stderr,
    reason = "test code: a broken expectation is the test's failure"
)]
mod tests;

pub(crate) use pack::Pack;
use sentence::opened;
use shortened::{Made, alone, shortened};

/// Samples in a moment, a twenty-fifth of a second: what comes out of the nets is told in these.
const MOMENT: usize = 640;
/// Moments in a second.
const SECOND: usize = 25;
/// The sentence is heard again after so many moments at the soonest.
const AGAIN: usize = SECOND / 5;
/// And no sooner than after so many times what hearing it took: a long one is heard less often, and a slow machine keeps up.
const RESTS: u32 = 8;
/// A word whose last piece was written so few moments before the sound's end is not shown while somebody speaks: more often
/// than not it is only the beginning of one, and another the next time.
const EDGE: usize = 6;
/// A net guesses whole words from the first moments of a sound: it is not asked before so many.
const FIRST: usize = SECOND / 5;
/// So little speech may be a single word.
const SHORT: usize = SECOND;
/// Silence that ends a sentence, whatever the net wrote.
const OVER: usize = 8 * SECOND / 5;
/// A sentence longer than this is cut where its words are farthest apart.
const LONGEST: usize = 20 * SECOND;
/// Sound heard again before an open sentence: after one that ended, and after one that was cut.
const BEFORE: [usize; 2] = [SECOND, 4 * SECOND];

/// Moments of silence after which it is asked whether the speaker has finished: soon, and once more if they are silent still.
const ASKED: [usize; 2] = [SECOND / 4, SECOND / 2];
/// By then all that was said has been heard, though a hearing was not due: what is asked is asked of those words, and hearing
/// and asking are not the work of one moment.
const STILL: usize = 3;
/// Of a long sentence so much is listened to for that.
const LATELY: usize = 10 * SECOND;

/// Whether somebody speaks in a moment of which each piece is as `likely` speech: `speaks` is whether they do at its end, and
/// was at the end of the one before.
fn voiced(
    speaks: &mut bool,
    [begins, goes_on]: [f32; 2],
    likely: impl Iterator<Item = f32>,
) -> bool {
    let mut spoke = false;
    for likely in likely {
        *speaks = likely > if *speaks { goes_on } else { begins };
        spoke |= *speaks;
    }
    spoke
}

/// The voice.
pub(crate) struct Talk<'a> {
    pack: &'a Pack,
    pauses: &'a Pauses,
    /// From where the pack's word that somebody has finished is right as often as not; none, it is not asked.
    evens: Option<f32>,
    language: Language,
    search: Search,
    hopes: Option<Hopes>,
    remembered: Remembered,
    heard: Heard,
    /// Sound that is no whole chunk for the pauses yet, and none for a moment.
    chunk: Vec<f32>,
    rest: Vec<f32>,
    /// The sound that may be heard again, from the moment `from`, and whether each moment of it is speech.
    sound: Vec<f32>,
    speech: Vec<bool>,
    from: usize,
    speaks: bool,
    /// Moments of silence since somebody spoke; none, nobody has in this sentence.
    quiet: Option<usize>,
    /// How likely they have finished, told once they are silent; none, somebody speaks or nothing tells it.
    done: Option<f32>,
    /// Where the open sentence begins, and how much before that is heard again with it.
    begins: usize,
    before: usize,
    /// The moment the sentence was last heard up to, and the first it may be heard again at.
    until: usize,
    next: usize,
    /// There was speech after that.
    more: bool,
    /// Speech there was in it when words were last written, and the pieces the open words were written in, after those of what
    /// was heard again before them, each at its moment of the voice.
    spoken: usize,
    wrote: Vec<Written>,
    /// The words that are open, those two hearings in a row wrote, and where the last hearing ended sentences.
    open: Vec<Word>,
    sure: Vec<Word>,
    ends: Vec<Word>,
    /// What stays, and whether a new sentence begins after it.
    settled: String,
    last: Option<Word>,
    ended: bool,
}

impl<'a> Talk<'a> {
    /// Begins to hear with `pack` what is `spoken`, where `phrases` are likely to be said.
    pub(crate) fn new(
        pack: &'a Pack,
        pauses: &'a Pauses,
        spoken: &Spoken,
        phrases: &[&str],
    ) -> Result<Self, Damaged> {
        let language = Language::read(&pack.file, spoken.code.as_str())?;
        let pieces = language.pieces.clone();
        let search = Search::read(&pack.file, pack.net.wide(), language.place, pieces)?;
        let hopes = if phrases.is_empty() {
            None
        } else {
            Hopes::new(phrases, &language.spelled(&pack.file))
        };
        Ok(Self {
            pack,
            pauses,
            evens: spoken.ends.map(|ends| f32::from(ends) / 100.0),
            language,
            search,
            hopes,
            remembered: Remembered::default(),
            heard: Heard::default(),
            chunk: Vec::new(),
            rest: Vec::new(),
            sound: Vec::new(),
            speech: Vec::new(),
            from: 0,
            speaks: false,
            quiet: None,
            done: None,
            begins: 0,
            before: 0,
            until: 0,
            next: 0,
            more: false,
            spoken: 0,
            wrote: Vec::new(),
            open: Vec::new(),
            sure: Vec::new(),
            ends: Vec::new(),
            settled: String::new(),
            last: None,
            ended: true,
        })
    }

    /// Words that stay.
    pub(crate) fn settled(&self) -> &str {
        &self.settled
    }

    /// Words after them that may still change.
    pub(crate) fn open(&self) -> String {
        let mut open = self.open.clone();
        if self.speaks && open.last().is_some_and(|word| word.to + EDGE > self.until) {
            open.pop();
        }
        if let Some(first) = open.first_mut().filter(|_| self.ended) {
            first.text = raised(&first.text);
        }
        self.language.text(&open)
    }

    /// How likely who spoke has finished; none, they speak, have said nothing, or the pack does not tell.
    pub(crate) const fn done(&self) -> Option<f32> {
        self.done
    }

    /// The moment the sound has come to.
    fn end(&self) -> usize {
        self.from + self.speech.len()
    }

    /// More of the voice, samples at 16 kHz.
    pub(crate) fn push(&mut self, sound: &[f32]) {
        self.rest.extend_from_slice(sound);
        let rest = std::mem::take(&mut self.rest);
        let (moments, rest) = rest.as_chunks::<MOMENT>();
        for moment in moments {
            self.moment(moment);
        }
        self.rest = rest.to_vec();
    }

    /// The words there are in all that has come, though a hearing is not due yet.
    pub(crate) fn now(&mut self) -> String {
        if self.more {
            self.hear();
        }
        self.text()
    }

    /// Nothing comes after: all the words.
    pub(crate) fn finish(&mut self) -> String {
        if !self.rest.is_empty() {
            let mut rest = std::mem::take(&mut self.rest);
            rest.resize(MOMENT, 0.0);
            self.take(&rest);
        }
        if self.more {
            self.hear();
        }
        self.settle(self.open.len(), self.end(), 0);
        self.text()
    }

    /// The whole text as it stands. The net may end a thought that was cut off with dots; the person said none, so they go.
    pub(crate) fn text(&self) -> String {
        let text = format!("{} {}", self.settled, self.open());
        let text = text.trim();
        let said = text.strip_suffix("...").or_else(|| text.strip_suffix('…'));
        said.unwrap_or(text).trim_end().to_owned()
    }

    /// Takes in a moment of sound and tells whether somebody speaks in it.
    fn take(&mut self, moment: &[f32]) {
        self.sound.extend_from_slice(moment);
        self.chunk.extend_from_slice(moment);
        let (chunks, rest) = self.chunk.as_chunks::<CHUNK>();
        let likely = chunks
            .iter()
            .map(|chunk| self.pauses.speech(&mut self.heard, chunk));
        let spoke = voiced(&mut self.speaks, self.pack.speech, likely);
        self.chunk = rest.to_vec();
        self.speech.push(spoke);
        if spoke {
            (self.quiet, self.more, self.done) = (Some(0), true, None);
        } else if let Some(quiet) = &mut self.quiet {
            *quiet += 1;
        }
    }

    fn moment(&mut self, moment: &[f32]) {
        self.take(moment);
        if self.quiet.is_some_and(|quiet| quiet >= OVER) {
            self.over();
            return;
        }
        // Not on the first moments of a sound: whole words would be guessed from them.
        let first = self.speech.iter().rev().take(FIRST).any(|speaks| !speaks);
        // Once they are silent it is not put off: what follows is asked of the words there are.
        let due = self.end() >= self.next || self.quiet.is_some_and(|quiet| quiet >= STILL);
        let enough = self.end() - self.begins >= FIRST;
        if self.more && enough && due && !(self.speaks && first) {
            self.hear();
            self.sentences();
        }
        if self.quiet.is_some_and(|quiet| ASKED.contains(&quiet)) {
            self.ask();
        }
        if self.end() - self.begins > LONGEST {
            self.cut();
        }
    }

    /// Asks whether who spoke has finished with the words that were heard: of the sound as it is, the silence after it no longer
    /// than it was, for by a longer one the pack takes hardly anybody to have finished.
    fn ask(&mut self) {
        let Some(evens) = self.evens.filter(|_| !self.open.is_empty()) else {
            return;
        };
        let from = self.begins.saturating_sub(self.before);
        let from = from.max(self.end().saturating_sub(LATELY)).max(self.from);
        let sound = &self.sound[(from - self.from) * MOMENT..];
        let picture = self.pack.spectrum.of(sound);
        let rows = self.pack.net.of(&picture, self.language.place);
        self.done = self.search.finished(&rows, &self.wrote, evens);
    }

    /// Hears the open sentence again, all of it, however short it is: whether there is enough of it yet is the caller's to say.
    fn hear(&mut self) {
        let began = Instant::now();
        let from = self.from.max(self.begins.saturating_sub(self.before));
        self.more = false;
        self.until = self.end();
        self.next = self.until + AGAIN;
        let (mut words, mut wrote) = self.heard_in(from, shortened);
        let begins = self.begins - self.from;
        let spoken = self.speech[begins..]
            .iter()
            .filter(|speaks| **speaks)
            .count();
        if words.is_empty() && (1..=SHORT).contains(&spoken) {
            // The nets miss a lone word that falls badly over the moments they hear in: by itself it falls otherwise.
            (words, wrote) = self.heard_in(self.begins, alone);
        }
        self.written(words, wrote, spoken);
        let rests = (began.elapsed() * RESTS).as_millis() / (1_000 / SECOND as u128);
        self.next = self
            .next
            .max(self.until + usize::try_from(rests).unwrap_or(LONGEST));
    }

    /// The open words the nets write of the sound from the moment `from` on, given to them as `made` makes it, and every piece
    /// they wrote.
    fn heard_in(&mut self, from: usize, made: Made) -> (Vec<Word>, Vec<Written>) {
        let at = from - self.from;
        let (sound, places) = made(&self.sound[at * MOMENT..], &self.speech[at..]);
        if places.is_empty() {
            return (Vec::new(), Vec::new());
        }
        let picture = self.pack.spectrum.of(&sound);
        let rows = self.pack.net.of(&picture, self.language.place);
        let text = self
            .search
            .text(&rows, self.hopes.as_ref(), &mut self.remembered);
        let place = |at: usize| from + places[at.min(places.len() - 1)];
        let words = words(&self.pack.file.pieces, &text).into_iter();
        let words = words.map(|word| Word {
            from: place(word.from),
            to: place(word.to),
            ..word
        });
        let open = opened(words.collect(), self.last.as_ref(), self.begins);
        let wrote = text.iter().map(|one| Written {
            at: place(one.at),
            ..*one
        });
        (open, wrote.collect())
    }
}
