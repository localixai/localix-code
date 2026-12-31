//! The sentence that is open: which of its words stay as it is heard again, and when it is over.

use super::{BEFORE, MOMENT, SECOND, Talk};
use crate::spelling::{Word, bare, raised};

/// Speech that words are taken to have come from, though a later hearing writes none.
const SURELY: usize = 2 * SECOND / 5;
/// Speech heard after the end of a sentence before it is taken for one.
const AFTER: usize = 3 * SECOND / 2;

impl Talk<'_> {
    /// Takes what a hearing wrote in place of what is open. Words two in a row wrote are not taken away by one that wrote fewer
    /// and nothing in their place; nor are any by one that wrote nothing at all, where there was speech enough. `spoken`: how much
    /// speech there was to hear.
    pub(super) fn written(&mut self, words: Vec<Word>, spoken: usize) {
        let near = |word: &Word, all: &[Word]| {
            let same = |other: &&Word| {
                other.to.abs_diff(word.to) < SECOND / 2 && bare(&other.text) == bare(&word.text)
            };
            all.iter().any(|other| same(&other))
        };
        let was = std::mem::take(&mut self.open);
        let wrote = !words.is_empty();
        let mut open = words;
        if open.len() < was.len() {
            let first = open
                .first()
                .map_or(usize::MAX, |word| word.from.saturating_sub(2));
            let stays = |word: &&Word| {
                word.to < first && (near(word, &self.sure) || !wrote && self.spoken >= SURELY)
            };
            let mut kept: Vec<Word> = was.iter().filter(stays).cloned().collect();
            kept.append(&mut open);
            open = kept;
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
        let apart =
            |at: &usize| self.open[at + 1].from - self.open[*at].to.min(self.open[at + 1].from);
        let longest = (0..self.open.len().saturating_sub(1))
            .rev()
            .max_by_key(apart);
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
