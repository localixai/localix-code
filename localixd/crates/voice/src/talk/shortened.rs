//! Sound as the nets hear it best: with no long silence in it.

use super::{MOMENT, SECOND};

/// Of a silence so much is kept on either side of it; the nets write nothing for a while after a longer one.
const SILENCE: usize = 4 * SECOND / 5;
/// The last word is written only once some silence after it was heard.
const TAIL: usize = 4 * SECOND / 5 * MOMENT;

/// Sound made ready for the nets, and the place each moment of it had.
pub(super) type Made = fn(&[f32], &[bool]) -> (Vec<f32>, Vec<usize>);

/// Silence a word by itself is heard after, and what is left on either side of it for its edges.
const HUSH: usize = SECOND / 2;
const EDGES: usize = SECOND / 5;

/// The speech of `sound` alone, from its first moment to its last, after half a second of no sound at all.
pub(super) fn alone(sound: &[f32], speech: &[bool]) -> (Vec<f32>, Vec<usize>) {
    let speaks = |at: &usize| speech[*at];
    let first = (0..speech.len()).find(speaks);
    let last = (0..speech.len()).rfind(speaks);
    let Some((first, last)) = first.zip(last) else {
        return (Vec::new(), Vec::new());
    };
    let (first, end) = (
        first.saturating_sub(EDGES),
        speech.len().min(last + 1 + EDGES),
    );
    let mut out = vec![0.0; HUSH * MOMENT];
    out.extend_from_slice(&sound[first * MOMENT..end * MOMENT]);
    out.resize(out.len() + TAIL, 0.0);
    let hush = std::iter::repeat_n(first, HUSH);
    (out, hush.chain(first..end).collect())
}

/// `sound` as the nets hear it best: a silence before the first word of a second at most, a longer one inside with its middle
/// left out, and some after the last word. With it the place each moment of it had.
pub(super) fn shortened(sound: &[f32], speech: &[bool]) -> (Vec<f32>, Vec<usize>) {
    let mut places = Vec::with_capacity(speech.len());
    let mut at = 0;
    while at < speech.len() {
        let long = speech[at..]
            .iter()
            .take_while(|speaks| **speaks == speech[at])
            .count();
        let end = at + long;
        if speech[at] {
            places.extend(at..end);
        } else if at == 0 {
            // Before the first word, or where there is none at all.
            places.extend(end - long.min(SECOND)..end);
        } else if end == speech.len() {
            places.extend(at..end.min(at + SILENCE));
        } else {
            let middle =
                at + SILENCE.min(long)..(end - SILENCE.min(long)).max(at + SILENCE.min(long));
            places.extend((at..end).filter(|place| !middle.contains(place)));
        }
        at = end;
    }
    if !speech.contains(&true) {
        return (Vec::new(), Vec::new());
    }
    let mut out = Vec::with_capacity(places.len() * MOMENT + TAIL);
    for place in &places {
        out.extend_from_slice(&sound[place * MOMENT..(place + 1) * MOMENT]);
    }
    out.resize(out.len() + TAIL, 0.0);
    (out, places)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_long_silence_loses_its_middle_and_a_short_one_nothing() {
        let told = |turns: &[usize]| {
            let speech = turns
                .iter()
                .enumerate()
                .flat_map(|(turn, long)| vec![turn % 2 == 1; *long]);
            let speech: Vec<bool> = speech.collect();
            let sound = vec![0.5; speech.len() * MOMENT];
            let (out, places) = shortened(&sound, &speech);
            assert!(places.is_empty() || out.len() == places.len() * MOMENT + TAIL);
            places
        };
        // A second is left before the first word, and the least of a pause that there is after the last.
        assert_eq!(told(&[40, 10, 30, 10, 5]), (15..95).collect::<Vec<_>>());
        let long: Vec<usize> = (0..30).chain(60..110).collect();
        assert_eq!(told(&[0, 10, 70, 10, 50]), long);
        assert_eq!(told(&[90]), Vec::<usize>::new());
    }

    #[test]
    fn a_word_by_itself_has_its_edges_and_nothing_else_of_what_was_around_it() {
        let speech = [vec![false; 50], vec![true; 6], vec![false; 40]].concat();
        let sound = vec![0.5; speech.len() * MOMENT];
        let (out, places) = alone(&sound, &speech);
        assert_eq!(places, [vec![45; HUSH], (45..61).collect()].concat());
        assert_eq!(out.len(), places.len() * MOMENT + TAIL);
        assert_eq!(out.iter().filter(|one| **one > 0.0).count(), 16 * MOMENT);
        assert_eq!(alone(&sound, &[false; 96]).1, Vec::<usize>::new());
    }
}
