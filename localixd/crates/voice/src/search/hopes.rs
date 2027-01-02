//! Phrases a person is likely to say: the names of what is asked about, a word that stops the work. A guess that begins to
//! write one is taken for likelier with every piece of it, and gives that back if it goes on otherwise.

use std::collections::{BTreeMap, BTreeSet, VecDeque};

/// How much likelier a piece of a hoped phrase is.
const HOPE: f32 = 1.3;

/// A place in the phrases: the pieces that led to it.
#[derive(Debug, Clone, Default)]
struct Place {
    next: BTreeMap<u32, usize>,
    /// The longest other beginning that what was written ends in.
    else_: usize,
    /// How many pieces led here, and how many of them are no whole phrase yet.
    pieces: usize,
    owed: usize,
}

/// The phrases, all their beginnings in one tree.
#[derive(Debug, Clone)]
pub(crate) struct Hopes(Vec<Place>);

/// `count` pieces of hope.
fn worth(count: usize) -> f32 {
    HOPE * localixd_nets::numbers::count(count)
}

impl Hopes {
    /// Of `phrases` as a language spells them in `pieces`, each piece with its number; none, where it can spell none.
    pub(crate) fn new(phrases: &[&str], pieces: &BTreeMap<&str, u32>) -> Option<Self> {
        let mut all = BTreeSet::new();
        for phrase in phrases {
            let phrase = phrase.trim();
            let lower = phrase.to_lowercase();
            for said in [phrase.to_owned(), raised(&lower), lower] {
                all.extend(spelled(&said, pieces));
            }
        }
        let mut places = vec![Place::default()];
        for phrase in all {
            let mut at = 0;
            for piece in phrase {
                let end = places.len();
                let next = *places[at].next.entry(piece).or_insert(end);
                if next == end {
                    let (pieces, owed) = (places[at].pieces + 1, places[at].owed + 1);
                    places.push(Place {
                        pieces,
                        owed,
                        ..Place::default()
                    });
                }
                at = next;
            }
            places[at].owed = 0;
        }
        (places.len() > 1).then(|| Self(linked(places)))
    }

    /// Where a guess stands after `piece`, and how much likelier that makes it, or less so.
    pub(super) fn after(&self, at: usize, piece: u32) -> (usize, f32) {
        let mut now = at;
        loop {
            if let Some(next) = self.0[now].next.get(&piece) {
                let likelier = if now == at {
                    worth(1)
                } else {
                    worth(self.0[*next].pieces) + self.lost(at)
                };
                return (*next, likelier);
            }
            if now == 0 {
                return (0, self.lost(at));
            }
            now = self.0[now].else_;
        }
    }

    /// What a guess gives back when it goes on with none of them.
    pub(super) fn lost(&self, at: usize) -> f32 {
        -worth(self.0[at].owed)
    }

    /// The pieces that lead on from there, or begin a phrase anew.
    pub(super) fn likelier(&self, at: usize) -> BTreeSet<u32> {
        let mut all = BTreeSet::new();
        let mut now = at;
        loop {
            all.extend(self.0[now].next.keys());
            if now == 0 {
                return all;
            }
            now = self.0[now].else_;
        }
    }
}

/// The tree with every place told where else what was written may lead.
fn linked(mut places: Vec<Place>) -> Vec<Place> {
    let mut left: VecDeque<usize> = places[0].next.values().copied().collect();
    while let Some(at) = left.pop_front() {
        let next: Vec<(u32, usize)> = places[at]
            .next
            .iter()
            .map(|(piece, to)| (*piece, *to))
            .collect();
        for (piece, to) in next {
            let mut other = places[at].else_;
            let found = loop {
                if let Some(found) = places[other].next.get(&piece) {
                    break *found;
                }
                if other == 0 {
                    break 0;
                }
                other = places[other].else_;
            };
            places[to].else_ = found;
            left.push_back(to);
        }
    }
    places
}

/// The first letter a capital one, as a sentence begins.
fn raised(phrase: &str) -> String {
    let mut letters = phrase.chars();
    let first = letters.next().into_iter().flat_map(char::to_uppercase);
    first.chain(letters).collect()
}

/// `phrase` in the pieces the net itself would write it in: its letters, and then, time after time, the two next to each
/// other that make the piece with the lowest number put together, as the pieces were once found.
fn spelled(phrase: &str, pieces: &BTreeMap<&str, u32>) -> Option<Vec<u32>> {
    let mut all = Vec::new();
    for word in phrase.split_whitespace() {
        let mut parts: Vec<String> = std::iter::once('▁')
            .chain(word.chars())
            .map(String::from)
            .collect();
        loop {
            let pairs = parts.windows(2).enumerate();
            let known =
                pairs.filter_map(|(at, two)| Some((*pieces.get(two.concat().as_str())?, at)));
            let Some((_, at)) = known.min() else {
                break;
            };
            let second = parts.remove(at + 1);
            parts[at].push_str(&second);
        }
        for part in &parts {
            all.push(*pieces.get(part.as_str())?);
        }
    }
    (!all.is_empty()).then_some(all)
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use super::*;

    const PIECES: [&str; 13] = [
        "", "▁", "y", "e", "s", "▁y", "es", "▁yes", "n", "o", "Y", "no", "▁no",
    ];

    fn pieces() -> BTreeMap<&'static str, u32> {
        PIECES
            .iter()
            .zip(0..)
            .skip(1)
            .map(|(piece, at)| (*piece, at))
            .collect()
    }

    #[test]
    fn a_phrase_is_spelled_as_its_pieces_were_found() {
        let pieces = pieces();
        assert_eq!(spelled("yes no", &pieces), Some(vec![7, 12]));
        assert_eq!(spelled("Yes", &pieces), Some(vec![1, 10, 6]));
        assert_eq!(spelled("yet", &pieces), None);
    }

    #[test]
    fn a_hope_in_vain_is_given_back_and_a_whole_phrase_is_not() {
        let hopes = Hopes::new(&["yes no"], &pieces()).unwrap();
        let near =
            |is: f32, wanted: f32| assert!((is - wanted).abs() < 1e-5, "{is} is not {wanted}");
        let (begun, likelier) = hopes.after(0, 7);
        near(likelier, HOPE);
        near(hopes.lost(begun), -HOPE);
        // Another word: what was given is taken back, and the phrase begins anew.
        let (other, back) = hopes.after(begun, 9);
        assert_eq!(other, 0);
        near(back, -HOPE);
        let (again, none) = hopes.after(begun, 7);
        assert_eq!(again, begun);
        near(none, 0.0);
        let (whole, likelier) = hopes.after(begun, 12);
        near(likelier, HOPE);
        near(hopes.lost(whole), 0.0);
        assert_eq!(hopes.likelier(begun), BTreeSet::from([1, 7, 12]));
    }

    #[test]
    fn no_hope_is_made_of_what_cannot_be_spelled() {
        assert!(Hopes::new(&["да", " "], &pieces()).is_none());
    }
}
