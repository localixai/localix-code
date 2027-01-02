//! One guess of a text while the search goes on, and how two that come to the same text are made one.

use std::rc::Rc;

use localixd_nets::numbers::exp;

use super::best::Best;
use super::recall::Recall;

/// A text as it is guessed: its last piece and the one before it, back to the first.
#[derive(Debug, Clone)]
pub(super) struct Guess {
    /// Its last piece among those written, one past its place; nought where none is.
    pub(super) last: usize,
    /// A number that is the same for the same text.
    pub(super) said: u64,
    pub(super) likely: f32,
    pub(super) hope: usize,
    pub(super) recall: Rc<Recall>,
    /// Its last piece is not remembered yet: that is work, done once the guess is known to go on.
    pub(super) fresh: Option<u32>,
}

/// The number of a text with one more piece.
pub(super) const fn longer(said: u64, piece: u32) -> u64 {
    (said ^ (piece as u64 + 1))
        .wrapping_mul(0x0000_0100_0000_01b3)
        .rotate_left(23)
}

/// `guess` among the others; one of the same text takes it in, and the likelier of the two says where its pieces were written. A
/// third is held against the two together, so which came first may tell: with the moments of the likeliest way by itself more words
/// were lost where a long sentence is cut (`benches/results/2027-01-01-voice-review.md`).
pub(super) fn put(guesses: &mut Vec<Guess>, guess: Guess) {
    let same = guesses.iter_mut().find(|other| other.said == guess.said);
    if let Some(other) = same {
        let (more, less) = (
            other.likely.max(guess.likely),
            other.likely.min(guess.likely),
        );
        if guess.likely > other.likely {
            *other = guess;
        }
        other.likely = more + exp(less - more).ln_1p();
    } else {
        guesses.push(guess);
    }
}

/// The `most` likeliest ways to go on: nothing written, which is as likely as `silence`, or one of the `first` pieces by its place,
/// each for as many moments as `lasts` says is likely.
pub(super) fn paired(
    most: usize,
    silence: f32,
    first: &[(f32, usize)],
    lasts: &[f32],
) -> Best<(usize, usize)> {
    let mut all = Best(Vec::with_capacity(most + 1));
    // Silence always goes on. It takes no piece's place among the first: for so long it may be unlikely.
    for (last, lasts) in lasts.iter().enumerate().skip(1) {
        all.offer(most, silence + lasts, (0, last));
    }
    for (likely, place) in first {
        for (last, lasts) in lasts.iter().enumerate() {
            all.offer(most, likely + lasts, (*place, last));
        }
    }
    all
}

#[cfg(test)]
#[allow(
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]
mod tests {
    use super::*;

    fn guess(last: usize, likely: f32) -> Guess {
        Guess {
            last,
            said: 7,
            likely,
            hope: 0,
            recall: Rc::new(Recall::default()),
            fresh: None,
        }
    }

    /// The sum of both is the text's; the moments are those of the way that was likelier, whichever came first.
    #[test]
    fn of_two_ways_to_one_text_the_likelier_says_when_it_was_written() {
        for ways in [[(2, -20.0), (1, -2.42)], [(1, -2.42), (2, -20.0)]] {
            let mut guesses = Vec::new();
            for (last, likely) in ways {
                put(&mut guesses, guess(last, likely));
            }
            let [one] = &guesses[..] else {
                panic!("one text is one guess")
            };
            assert_eq!(one.last, 1);
            assert!((one.likely + 2.42).abs() < 1e-5);
        }
    }

    /// Every way there is, and the first four of them.
    fn every(silence: f32, pieces: &[f32], lasts: &[f32]) -> Vec<(usize, usize)> {
        let mut all = Vec::new();
        for (last, long) in lasts.iter().enumerate() {
            if last > 0 {
                all.push((silence + long, (0, last)));
            }
            for (at, piece) in pieces.iter().enumerate() {
                all.push((piece + long, (at + 1, last)));
            }
        }
        all.sort_by(|a, b| b.0.total_cmp(&a.0));
        all.into_iter().take(4).map(|(_, what)| what).collect()
    }

    #[test]
    fn the_likeliest_ways_to_go_on_are_those_of_all_there_are() {
        let of = |silence: f32, pieces: &[f32], lasts: &[f32]| {
            let mut first = Best(Vec::new());
            for (at, piece) in pieces.iter().enumerate() {
                first.offer(4, *piece, at + 1);
            }
            let found = paired(4, silence, &first.0, lasts);
            let found: Vec<(usize, usize)> = found.0.into_iter().map(|(_, what)| what).collect();
            assert_eq!(found, every(silence, pieces, lasts));
            found
        };
        // Silence cannot take no moment, so what comes with it is unlikely: the fourth piece is not.
        let found = of(
            f32::ln(0.40),
            &[0.25, 0.16, 0.11, 0.08].map(f32::ln),
            &[0.99, 0.01].map(f32::ln),
        );
        assert_eq!(found, [(1, 0), (2, 0), (3, 0), (4, 0)]);
        let mut seed = 1_u32;
        let mut next = || {
            seed = seed.wrapping_mul(48_271) % 0x7fff_ffff;
            let part = localixd_nets::numbers::count(usize::try_from(seed % 9_973).unwrap());
            -part / 1_000.0
        };
        for _ in 0..2_000 {
            let pieces: Vec<f32> = (0..9).map(|_| next()).collect();
            let lasts: Vec<f32> = (0..5).map(|_| next()).collect();
            of(next(), &pieces, &lasts);
        }
    }
}
