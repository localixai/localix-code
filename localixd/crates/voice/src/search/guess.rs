//! One guess of a text while the search goes on, and how two that come to the same text are made one.

use std::rc::Rc;

use localixd_nets::numbers::exp;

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

/// `guess` among the others; one of the same text takes it in, and the likelier of the two says where its pieces were written.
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

#[cfg(test)]
#[allow(
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]
mod tests {
    use super::*;

    /// The sum of both is the text's; the moments are those of the way that was likelier, whichever came first.
    #[test]
    fn of_two_ways_to_one_text_the_likelier_says_when_it_was_written() {
        let guess = |last, likely| Guess {
            last,
            said: 7,
            likely,
            hope: 0,
            recall: Rc::new(Recall::default()),
            fresh: None,
        };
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
}
