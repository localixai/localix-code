//! Whether who speaks has finished: told by some packs from the last two seconds of the sound and from the text, after a short
//! silence. It is not a list of words that end nothing, so it holds in every language of the pack.

use localixd_nets::numbers::{bend, more, shares, sigmoid};

use crate::net::{Damaged, File, Through};

/// The piece a net writes when it takes the speaker to have finished: it is no text, though the packs name a mark there.
pub(crate) const FINISHED: u32 = 12;

/// So many of the last moments are looked at.
const LAST: usize = 50;

/// What tells it.
#[derive(Debug, Clone)]
pub(super) struct Ends {
    hears: Through,
    /// How far from the end a moment is, told in as many numbers.
    places: Vec<f32>,
    counts: Through,
    reads: Through,
    both: Through,
    tells: Through,
}

/// `likely` with `evens`, where it is right as often as not, moved to a half: languages differ in it, and who reads it does not.
pub(super) fn evened(likely: f32, evens: f32) -> f32 {
    if likely < evens {
        likely / evens / 2.0
    } else {
        0.5 + (likely - evens) / (1.0 - evens) / 2.0
    }
}

/// Every number bent.
fn bent(mut all: Vec<f32>) -> Vec<f32> {
    for one in &mut all {
        *one = bend(*one);
    }
    all
}

impl Ends {
    /// Reads it from a pack whose net gives rows of `wide` and remembers a text in `told` numbers; none, the pack has none.
    pub(super) fn read(file: &File, wide: usize, told: usize) -> Result<Option<Self>, Damaged> {
        let name = |part: &str| format!("eou_head.{part}");
        if !file.has(&name("pos")) {
            return Ok(None);
        }
        let hears = file.through(&name("e.0"), wide)?;
        let reads = file.through(&name("d.0"), told)?;
        let both = file.through(&name("out.0"), 2 * hears.wide() + reads.wide())?;
        Ok(Some(Self {
            places: file.numbers(&name("pos"), LAST * hears.wide())?,
            counts: file.through(&name("att"), hears.wide())?,
            tells: file.through(&name("out.2"), both.wide())?,
            hears,
            reads,
            both,
        }))
    }

    /// How likely who speaks has finished: `rows`, what the net made of the sound, and `text`, what is remembered of what was
    /// written of it.
    pub(super) fn likely(&self, rows: &[f32], text: &[f32]) -> f32 {
        let long = self.hears.long();
        let last = &rows[rows.len().saturating_sub(LAST * long)..];
        let high = last.len() / long;
        let wide = self.hears.wide();
        let mut heard = bent(self.hears.of(last, high));
        let places = &self.places[(LAST - high) * wide..];
        for (one, place) in heard.iter_mut().zip(places) {
            *one += place;
        }
        let mut counts = self.counts.of(&heard, high);
        shares(&mut counts);
        let mut all = vec![0.0; wide];
        for (row, share) in heard.chunks_exact(wide).zip(&counts) {
            for (to, one) in all.iter_mut().zip(row) {
                *to = more(*share, *one, *to);
            }
        }
        all.extend_from_slice(&heard[(high - 1) * wide..]);
        all.extend(bent(self.reads.of(text, 1)));
        let told = self.tells.of(&bent(self.both.of(&all, 1)), 1);
        told.first().copied().map_or(0.0, sigmoid)
    }
}

#[cfg(test)]
mod tests {
    use super::evened;

    #[test]
    fn where_a_language_is_right_as_often_as_not_is_a_half_in_every_one() {
        for evens in [0.7, 0.85] {
            let told = [0.0, evens / 2.0, evens, f32::midpoint(evens, 1.0), 1.0];
            for (likely, is) in told.into_iter().zip([0.0, 0.25, 0.5, 0.75, 1.0]) {
                assert!(
                    (evened(likely, evens) - is).abs() < 1e-6,
                    "{evens}: {likely}"
                );
            }
        }
    }
}
