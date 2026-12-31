//! What was most likely said: for every twenty-fifth of a second the net gives how likely each piece of a word is to be written
//! there, after what was written so far. Four guesses go along side by side; each writes a piece or none and goes on by as
//! many moments as the net says the piece took, and those that come to the same text are one.

use std::collections::BTreeMap;
use std::rc::Rc;

use localixd_nets::numbers::{exp, sum, tanh};

use crate::net::{Damaged, File, Through};

mod best;
mod ends;
mod hopes;
mod recall;

use best::Best;
use ends::Ends;
pub(crate) use ends::FINISHED;
pub(crate) use hopes::Hopes;
use recall::{Recall, Recalls};

/// So many guesses go on side by side.
const GUESSES: usize = 4;
/// So many times over is a moment written at, before the text goes on by one.
const AT_ONCE: usize = 6;
/// What was remembered of so many texts is kept for the next time the same sound is heard, a little longer.
const REMEMBERED: usize = 512;

/// A piece that was written, and the twenty-fifth of a second it was written at.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Written {
    /// The piece's number.
    pub(crate) piece: u32,
    /// The moment.
    pub(crate) at: usize,
}

/// What the search is made of, for one language.
#[derive(Debug, Clone)]
pub(crate) struct Search {
    hears: Through,
    recalls: Recalls,
    /// How likely each of `pieces` is.
    writes: Through,
    /// The pieces this language is written in, by their numbers; the first is none at all.
    pieces: Vec<u32>,
    /// How likely it is that a piece took so many moments; where the net does not say, each takes one.
    lasts: Option<Through>,
    /// What tells that the speaker has finished, in a pack that has it.
    ends: Option<Ends>,
}

/// A text as it is guessed: its last piece and the one before it, back to the first.
#[derive(Debug, Clone)]
struct Guess {
    /// Its last piece among those written, one past its place; nought where none is.
    last: usize,
    /// A number that is the same for the same text.
    said: u64,
    likely: f32,
    hope: usize,
    recall: Rc<Recall>,
    /// Its last piece is not remembered yet: that is work, done once the guess is known to go on.
    fresh: Option<u32>,
}

/// What was remembered of the texts guessed so far, by their numbers.
#[derive(Debug, Default)]
pub(crate) struct Remembered(BTreeMap<u64, Rc<Recall>>);

/// The number of a text with one more piece.
const fn longer(said: u64, piece: u32) -> u64 {
    (said ^ (piece as u64 + 1))
        .wrapping_mul(0x0000_0100_0000_01b3)
        .rotate_left(23)
}

/// `guess` among the others; one of the same text takes it in.
fn put(guesses: &mut Vec<Guess>, guess: Guess) {
    let same = guesses.iter_mut().find(|other| other.said == guess.said);
    if let Some(other) = same {
        let (more, less) = (
            other.likely.max(guess.likely),
            other.likely.min(guess.likely),
        );
        other.likely = more + exp(less - more).ln_1p();
    } else {
        guesses.push(guess);
    }
}

/// Each number as the logarithm of its share of all.
fn shares(row: &mut [f32]) {
    let most = row.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    let all = most + sum(row, |one| exp(one - most)).ln();
    for one in row {
        *one -= all;
    }
}

impl Search {
    /// Reads it from a pack for the language `language`, which is written in `pieces`.
    pub(crate) fn read(
        file: &File,
        wide: usize,
        language: usize,
        pieces: Vec<u32>,
    ) -> Result<Self, Damaged> {
        let hears = file.through("joiner.encoder_proj", wide)?;
        let row = hears.wide();
        let writes = file.through("joiner.output_linear", row)?;
        let lasts = file.has("joiner.duration_linear.weight");
        let lasts = lasts.then(|| file.through("joiner.duration_linear", row));
        let recalls = Recalls::read(file, row, language)?;
        if pieces.first() != Some(&0) {
            return Err("a language that cannot be silent".into());
        }
        Ok(Self {
            ends: Ends::read(file, wide, recalls.wide())?,
            recalls,
            writes: writes.chosen(&pieces)?,
            hears,
            pieces,
            lasts: lasts.transpose()?,
        })
    }

    /// Whether the pack tells that a speaker has finished.
    pub(crate) const fn tells_ends(&self) -> bool {
        self.ends.is_some()
    }

    /// How likely the speaker has finished with `text`, of which `rows` is what the net made up to a short silence.
    pub(crate) fn finished(&self, rows: &[f32], text: &[Written]) -> Option<f32> {
        let ends = self.ends.as_ref().filter(|_| !rows.is_empty())?;
        let pieces = text.iter().map(|written| written.piece);
        let said = pieces.filter(|piece| *piece != FINISHED);
        let recall = said.fold(self.recalls.nothing(), |now, piece| {
            self.recalls.after(&now, piece)
        });
        Some(ends.likely(rows, &self.recalls.whole(&recall)))
    }

    /// The most likely text of `rows`, what the net made of a sound. `hopes` are phrases that are likelier than others.
    pub(crate) fn text(
        &self,
        rows: &[f32],
        hopes: Option<&Hopes>,
        remembered: &mut Remembered,
    ) -> Vec<Written> {
        let row = self.hears.wide();
        let high = rows.len() / self.hears.long();
        let heard = self.hears.of(rows, high);
        let mut going = Going {
            search: self,
            hopes,
            remembered,
            written: Vec::new(),
            ahead: vec![Vec::new(); high + 1],
        };
        let first = Guess {
            last: 0,
            said: 0,
            likely: 0.0,
            hope: 0,
            recall: going.recall(0, None),
            fresh: None,
        };
        going.ahead[0].push(first);
        for (at, heard) in heard.chunks_exact(row).enumerate() {
            going.moment(at, heard);
        }
        going.best()
    }
}

/// A search on its way through a sound.
struct Going<'a> {
    search: &'a Search,
    hopes: Option<&'a Hopes>,
    remembered: &'a mut Remembered,
    /// Every piece any guess wrote, and one past the place of the piece before it.
    written: Vec<(Written, usize)>,
    /// The guesses that go on at each moment; at the last, those that are done.
    ahead: Vec<Vec<Guess>>,
}

impl Going<'_> {
    /// What is remembered of the text `said`, which is one with a piece more.
    fn recall(&mut self, said: u64, before: Option<(&Recall, u32)>) -> Rc<Recall> {
        if let Some(known) = self.remembered.0.get(&said) {
            return Rc::clone(known);
        }
        let recalls = &self.search.recalls;
        let made = Rc::new(match before {
            Some((before, piece)) => recalls.after(before, piece),
            None => recalls.nothing(),
        });
        if self.remembered.0.len() >= REMEMBERED {
            self.remembered.0.clear();
        }
        self.remembered.0.insert(said, Rc::clone(&made));
        made
    }

    /// Everything that is written at the moment `at`, of which `heard` is what the net made.
    fn moment(&mut self, at: usize, heard: &[f32]) {
        let mut now = std::mem::take(&mut self.ahead[at]);
        for turn in 0..=AT_ONCE {
            if now.is_empty() {
                break;
            }
            now.sort_by(|a, b| b.likely.total_cmp(&a.likely));
            now.truncate(GUESSES);
            for guess in &mut now {
                if let Some(piece) = guess.fresh.take() {
                    guess.recall = self.recall(guess.said, Some((&guess.recall, piece)));
                }
            }
            if turn == AT_ONCE {
                break;
            }
            now = self.turn(at, heard, &now);
        }
        // Those that still write at this moment after so many pieces go on by one.
        for guess in now {
            put(&mut self.ahead[at + 1], guess);
        }
    }

    /// Every guess goes on by what is likeliest after it; those that stay at the moment come back.
    fn turn(&mut self, at: usize, heard: &[f32], now: &[Guess]) -> Vec<Guess> {
        let Search {
            writes,
            lasts,
            pieces,
            ..
        } = self.search;
        let mut rows = Vec::with_capacity(now.len() * heard.len());
        for guess in now {
            rows.extend(
                heard
                    .iter()
                    .zip(&guess.recall.out)
                    .map(|(a, b)| tanh(a + b)),
            );
        }
        let mut likely = writes.of(&rows, now.len());
        let mut lasts = match lasts {
            Some(lasts) => lasts.of(&rows, now.len()),
            None => [f32::NEG_INFINITY, 0.0].repeat(now.len()),
        };
        let each = lasts.len() / now.len();
        let mut stay = Vec::new();
        let both = likely
            .chunks_exact_mut(pieces.len())
            .zip(lasts.chunks_exact_mut(each));
        for (guess, (likely, lasts)) in now.iter().zip(both) {
            shares(likely);
            shares(lasts);
            for (likely, (place, last)) in self.likeliest(guess, likely, lasts).0 {
                let mut next = guess.clone();
                next.likely += likely;
                let piece = pieces[place];
                if piece != 0 {
                    if let Some(hopes) = self.hopes {
                        next.hope = hopes.after(guess.hope, piece).0;
                    }
                    self.written.push((Written { piece, at }, guess.last));
                    next.last = self.written.len();
                    next.said = longer(guess.said, piece);
                    next.fresh = Some(piece);
                }
                if last == 0 {
                    put(&mut stay, next);
                } else {
                    let to = (at + last).min(self.ahead.len() - 1);
                    put(&mut self.ahead[to], next);
                }
            }
        }
        stay
    }

    /// The likeliest ways for one guess to go on: a piece by its place, and how many moments it takes.
    fn likeliest(&self, guess: &Guess, likely: &[f32], lasts: &[f32]) -> Best<(usize, usize)> {
        let mut first = Best(Vec::with_capacity(GUESSES + 1));
        let hopes = self.hopes.map(|hopes| (hopes, hopes.lost(guess.hope)));
        // Whatever is written next gives back what was hoped for in vain; silence leaves the hope as it is.
        let lost = hopes.map_or(0.0, |(_, lost)| lost);
        first.offer(GUESSES, likely[0], 0);
        for (place, likely) in likely.iter().enumerate().skip(1) {
            first.offer(GUESSES, likely + lost, place);
        }
        if let Some((hopes, _)) = hopes {
            for piece in hopes.likelier(guess.hope) {
                let Ok(place) = self.search.pieces.binary_search(&piece) else {
                    continue;
                };
                first.0.retain(|(_, other)| *other != place);
                first.offer(
                    GUESSES,
                    likely[place] + hopes.after(guess.hope, piece).1,
                    place,
                );
            }
        }
        let mut best = Best(Vec::with_capacity(GUESSES + 1));
        for (likely, place) in first.0 {
            // Silence always goes on.
            let least = usize::from(place == 0);
            for (last, lasts) in lasts.iter().enumerate().skip(least) {
                best.offer(GUESSES, likely + lasts, (place, last));
            }
        }
        best
    }

    /// The likeliest text of all that came to the end.
    fn best(mut self) -> Vec<Written> {
        let done = self.ahead.pop().unwrap_or_default();
        let hopes = self.hopes;
        let likely = |guess: &Guess| {
            let lost = hopes.map_or(0.0, |hopes| hopes.lost(guess.hope));
            guess.likely + lost
        };
        let best = done.iter().max_by(|a, b| likely(a).total_cmp(&likely(b)));
        let mut last = best.map_or(0, |best| best.last);
        let mut text = Vec::new();
        while let Some((written, before)) = last.checked_sub(1).and_then(|at| self.written.get(at))
        {
            text.push(*written);
            last = *before;
        }
        text.reverse();
        text
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shares_are_logarithms_that_add_up_to_one() {
        let mut row = vec![0.5, 2.0, -1.0, 3.0];
        shares(&mut row);
        let whole: f32 = row.iter().map(|one| one.exp()).sum();
        assert!((whole - 1.0).abs() < 1e-5);
        assert!((row[3] - row[1] - 1.0).abs() < 1e-5);
    }
}
