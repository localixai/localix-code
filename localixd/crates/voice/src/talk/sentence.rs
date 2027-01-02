//! The sentence that is open: which of its words stay as it is heard again, and when it is over.

use super::{BEFORE, LONGEST, MOMENT, SECOND, Talk};
use crate::search::Written;
use crate::spelling::{Word, bare, raised};

/// Speech that words are taken to have come from, though a later hearing writes none.
const SURELY: usize = 2 * SECOND / 5;
/// Speech heard after the end of a sentence before it is taken for one.
const AFTER: usize = 3 * SECOND / 2;

/// A sentence is cut no sooner than so far into it, or most of it would be heard again all the same, and no later than so far
/// from its end, where the words may still change.
const INTO: usize = LONGEST / 4;
const FROM_END: usize = 2 * SECOND;

/// Which of `words` are of the open sentence, that begins at `begins`, and not of the sound heard again before it, whose last
/// word was `last`. A word may be written a few moments from where it was the last time, so the last one is looked for by what
/// it is, near where it was, and what is after it is open: the place alone would have it twice, or lose the next.
pub(super) fn opened(mut words: Vec<Word>, last: Option<&Word>, begins: usize) -> Vec<Word> {
    let is = |last: &Word| {
        let text = bare(&last.text);
        let same = words
            .iter()
            .enumerate()
            .filter(|(_, word)| bare(&word.text) == text);
        let off = |word: &Word| word.to.abs_diff(last.to);
        let nearest = same.min_by_key(|(_, word)| off(word));
        nearest.filter(|(_, word)| off(word) < SECOND / 2)
    };
    if let Some((at, _)) = last.and_then(is) {
        return words.split_off(at + 1);
    }
    // Written otherwise this time: a word that lies over the cut is of the side most of it is on.
    words.retain(|word| word.from.midpoint(word.to) >= begins);
    words
}

/// After which of the `open` words a sentence from `begins` to `end` is cut: where they are farthest apart, far enough into
/// it and from its end where there is such a place.
fn parted(open: &[Word], begins: usize, end: usize) -> Option<usize> {
    let apart = |at: &usize| open[at + 1].from.saturating_sub(open[*at].to);
    let far = |at: &usize| open[*at].to >= begins + INTO && open[at + 1].from + FROM_END <= end;
    let all = || 0..open.len().saturating_sub(1);
    let there = all().filter(far).max_by_key(apart);
    there.or_else(|| all().max_by_key(apart))
}

/// The pieces of the words that are open, where those `kept` of what there `was`, which was written in `old`, stand before the
/// `open` ones of `new`.
fn after(
    old: &[Written],
    (was, kept): (&[Word], &[Word]),
    new: Vec<Written>,
    open: &[Word],
) -> Vec<Written> {
    if kept.is_empty() {
        return new;
    }
    let begins = was.first().map_or(0, |word| word.from);
    let stays = |one: &&Written| {
        let of = |word: &Word| (word.from..=word.to).contains(&one.at);
        one.at < begins || kept.iter().any(of)
    };
    let next = open.first().map_or(usize::MAX, |word| word.from);
    let more = new.into_iter().filter(|one| one.at >= next);
    old.iter().filter(stays).copied().chain(more).collect()
}

impl Talk<'_> {
    /// Takes what a hearing wrote in place of what is open. Words two in a row wrote are not taken away by one that wrote fewer
    /// and nothing in their place; nor are any by one that wrote nothing at all, where there was speech enough. `spoken`: how much
    /// speech there was to hear; `wrote`: the pieces it was written in.
    pub(super) fn written(&mut self, words: Vec<Word>, wrote: Vec<Written>, spoken: usize) {
        let near = |word: &Word, all: &[Word]| {
            let same = |other: &&Word| {
                other.to.abs_diff(word.to) < SECOND / 2 && bare(&other.text) == bare(&word.text)
            };
            all.iter().any(|other| same(&other))
        };
        let was = std::mem::take(&mut self.open);
        let (pieces, wrote) = (wrote, !words.is_empty());
        let mut open = words;
        if open.len() < was.len() {
            let first = open
                .first()
                .map_or(usize::MAX, |word| word.from.saturating_sub(2));
            let stays = |word: &&Word| {
                word.to < first && (near(word, &self.sure) || !wrote && self.spoken >= SURELY)
            };
            let mut kept: Vec<Word> = was.iter().filter(stays).cloned().collect();
            self.wrote = after(&self.wrote, (&was, &kept), pieces, &open);
            kept.append(&mut open);
            open = kept;
        } else {
            self.wrote = pieces;
        }
        if wrote {
            self.spoken = spoken;
        }
        self.sure = open
            .iter()
            .filter(|word| near(word, &was))
            .cloned()
            .collect();
        self.open = open;
    }

    /// A sentence that another has begun after is over, once the last two hearings ended it at the same word and the last heard
    /// enough of what follows: over a short stretch a pause is often taken for an end.
    pub(super) fn sentences(&mut self) {
        let is_end = |word: &&Word| self.language.ends(&word.text);
        let ends: Vec<Word> = self.open.iter().filter(is_end).cloned().collect();
        let were = std::mem::replace(&mut self.ends, ends);
        let next = self.open.iter().skip(1);
        let last = self
            .open
            .iter()
            .zip(next)
            .enumerate()
            .rev()
            .find(|(_, (word, _))| is_end(word));
        let Some((at, (word, next))) = last else {
            return;
        };
        let same = |was: &Word| was.to.abs_diff(word.to) < 3 && bare(&was.text) == bare(&word.text);
        if self.until >= word.to + AFTER && were.iter().any(same) {
            let cut = word.to.midpoint(next.from);
            self.settle(at + 1, cut, BEFORE[0]);
        }
    }

    /// A sentence too long to be heard again and again is cut at its longest pause; sound with no words in it is let go.
    pub(super) fn cut(&mut self) {
        let longest = parted(&self.open, self.begins, self.end());
        if let Some(at) = longest {
            let cut = self.open[at].to.midpoint(self.open[at + 1].from);
            self.settle(at + 1, cut, BEFORE[1]);
        } else {
            // What is heard again keeps its word open, or it would be there twice.
            let cut = self.end() - BEFORE[1];
            let count = self.open.iter().take_while(|word| word.from < cut);
            self.settle(count.count(), cut, BEFORE[0]);
        }
    }

    /// Silence for long enough: the sentence is over, whatever mark the net wrote.
    pub(super) fn over(&mut self) {
        if self.more {
            self.hear();
        }
        if let Some(last) = self.open.last_mut() {
            last.text = self.language.ended(&last.text);
        }
        self.settle(self.open.len(), self.end(), 0);
        (self.quiet, self.more) = (None, false);
    }

    /// The first `count` open words stay; what is open begins at the moment `cut`, and is heard with `before` moments of what
    /// came before.
    pub(super) fn settle(&mut self, count: usize, cut: usize, before: usize) {
        let mut rest = self.open.split_off(count);
        std::mem::swap(&mut rest, &mut self.open);
        if let Some(first) = rest.first_mut().filter(|_| self.ended) {
            first.text = raised(&first.text);
        }
        if let Some(last) = rest.last() {
            self.ended = self.language.ends(&last.text);
            let text = self.language.text(&rest);
            if !self.settled.is_empty() && !text.is_empty() {
                self.settled.push(' ');
            }
            self.settled.push_str(&text);
            self.last = Some(last.clone());
        }
        let begins = |word: &Word| word.from >= cut;
        self.sure.retain(begins);
        self.ends.retain(begins);
        (self.begins, self.before, self.spoken) = (cut, before, 0);
        // Sound nobody hears again is let go.
        let gone = cut
            .saturating_sub(before.max(BEFORE[1]))
            .saturating_sub(self.from);
        self.sound.drain(..gone * MOMENT);
        self.speech.drain(..gone);
        self.from += gone;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn word(text: &str, from: usize, to: usize) -> Word {
        Word {
            text: text.to_owned(),
            from,
            to,
        }
    }

    /// `well` stays and the sentence is cut at 11, between it and `now`; then all of it is heard again.
    #[test]
    fn the_last_word_before_a_cut_is_not_there_twice_and_the_first_after_it_is_not_lost() {
        let last = word("well,", 8, 10);
        let after = |words: &[Word]| {
            let open = opened(words.to_vec(), Some(&last), 11);
            open.into_iter().map(|word| word.text).collect::<Vec<_>>()
        };
        let so = word("so", 3, 3);
        let same = [so.clone(), word("well,", 8, 10), word("now", 12, 12)];
        assert_eq!(after(&same), ["now"]);
        let later = [so.clone(), word("Well", 11, 12), word("now", 14, 14)];
        assert_eq!(after(&later), ["now"], "written a moment later");
        let sooner = [so.clone(), word("well", 7, 8), word("now", 10, 10)];
        assert_eq!(after(&sooner), ["now"], "written a moment sooner");
        let twice = [so.clone(), word("well", 8, 10), word("well", 11, 11)];
        assert_eq!(after(&twice), ["well"], "said twice");
        let other = [so, word("while", 8, 10), word("now", 11, 11)];
        assert_eq!(after(&other), ["now"], "written otherwise");
    }

    #[test]
    fn a_long_sentence_said_with_no_pause_is_cut_far_into_it() {
        let words = (0..50).map(|at| word(&at.to_string(), at * 10 + 3, at * 10 + 8));
        let mut open: Vec<Word> = words.collect();
        // The one pause is after the first word.
        open[0].to = 4;
        let at = parted(&open, 0, 501);
        let at = at.map(|at| open[at].to);
        assert!(
            at.is_some_and(|to| (INTO..=501 - FROM_END).contains(&to)),
            "{at:?}"
        );
        // Where all that was said is in its beginning, there.
        assert_eq!(parted(&open[..3], 0, 501), Some(0));
        assert_eq!(parted(&open[..1], 0, 501), None);
    }
}
