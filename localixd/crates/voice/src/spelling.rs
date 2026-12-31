//! A language as a pack has it: which pieces its words are spelled from, and how its sentences look. All of it is the pack's
//! own word; nothing here knows a language by its name.

use std::collections::{BTreeMap, BTreeSet};

use crate::net::{Damaged, File};
use crate::search::Written;

/// A word, or as much as is written without a space, and the moments of its first and last piece.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Word {
    /// As it is written.
    pub(crate) text: String,
    /// The twenty-fifth of a second its first piece was written at.
    pub(crate) from: usize,
    /// And its last.
    pub(crate) to: usize,
}

/// A language of a pack.
#[derive(Debug, Clone)]
pub(crate) struct Language {
    /// Which of the pack's languages it is.
    pub(crate) place: usize,
    /// The pieces it is written in, by their numbers.
    pub(crate) pieces: Vec<u32>,
    /// What ends its sentences where the net wrote no mark.
    stop: char,
    /// What stands for the two quotes the net writes.
    quotes: Option<[char; 2]>,
    /// More marks a sentence of it ends in, and more that no sentence does.
    ends: String,
    trails: String,
}

/// The piece a net writes when it takes the speaker to have finished: it is no text, though the packs name a mark there.
const FINISHED: u32 = 12;
/// The quotes the nets write, whatever the language has.
const QUOTES: [char; 2] = ['«', '»'];
/// Marks a sentence ends in, in any language that has them.
const ENDS: [char; 6] = ['.', '?', '!', '…', '។', '؟'];
/// Marks that stand between two parts of one.
const TRAILS: [char; 8] = [',', ';', ':', '—', '–', '-', '،', '؛'];

impl Language {
    /// The language `code` of a pack, or the first of its kinds there: `no` where the pack has two ways to write it.
    pub(crate) fn read(file: &File, code: &str) -> Result<Self, Damaged> {
        let count = file.setting("n_langs", 1..=256)?;
        let named = |at: usize| file.text(&format!("lang.{at}")).unwrap_or_default();
        let kind = |at: &usize| named(*at).split('-').next() == Some(code);
        let place = (0..count)
            .find(|at| named(*at) == code)
            .or_else(|| (0..count).find(kind));
        let place = place.ok_or_else(|| format!("it has no language {code}"))?;
        let of = |part: &str| {
            file.text(&format!("lang.{place}.{part}"))
                .unwrap_or_default()
        };
        let mut quotes = of("quotes").chars();
        Ok(Self {
            place,
            pieces: pieces(file, place, count)?,
            stop: of("full_stop").chars().next().unwrap_or('.'),
            quotes: quotes
                .next()
                .zip(quotes.next())
                .map(|(open, close)| [open, close]),
            ends: of("ends").to_owned(),
            trails: of("trim").to_owned(),
        })
    }

    /// The pieces it is written in, by how they are spelled.
    pub(crate) fn spelled<'a>(&self, file: &'a File) -> BTreeMap<&'a str, u32> {
        let spelled = |piece: &u32| {
            let at = usize::try_from(*piece).ok()?;
            Some((file.pieces.get(at)?.as_str(), *piece))
        };
        self.pieces.iter().filter_map(spelled).collect()
    }

    /// Whether a sentence ends with `word`.
    pub(crate) fn ends(&self, word: &str) -> bool {
        let word = word.trim_end_matches(['"', '»', '”', '“', '」']);
        word.ends_with(|mark| ENDS.contains(&mark) || self.ends.contains(mark))
    }

    /// `word` as the last of a sentence: with a mark that ends it.
    pub(crate) fn ended(&self, word: &str) -> String {
        if self.ends(word) {
            return word.to_owned();
        }
        let trails = |mark| TRAILS.contains(&mark) || self.trails.contains(mark);
        let mut word = word.trim_end_matches(trails).to_owned();
        word.push(self.stop);
        word
    }

    /// `text` with the quotes the language writes.
    fn quoted(&self, text: &str) -> String {
        let Some(own) = self.quotes else {
            return text.to_owned();
        };
        let own = |mark| match QUOTES.iter().position(|quote| *quote == mark) {
            Some(at) => own[at],
            None => mark,
        };
        text.chars().map(own).collect()
    }

    /// `words` as a text, quotes in pairs alone.
    pub(crate) fn text(&self, words: &[Word]) -> String {
        let words: Vec<&str> = words.iter().map(|word| word.text.as_str()).collect();
        self.quoted(&paired(&words.join(" ")))
    }
}

/// The numbers of the pieces the language `place` of `count` is written in: those every one shares, its own, and none with a
/// letter that only others have.
fn pieces(file: &File, place: usize, count: usize) -> Result<Vec<u32>, Damaged> {
    let (shared, each) = (
        file.setting("shared", 0..=65_536)?,
        file.setting("lang_size", 0..=65_536)?,
    );
    let own = |at: usize| {
        file.text(&format!("lang.{at}.own"))
            .unwrap_or_default()
            .chars()
    };
    let mine: BTreeSet<char> = own(place).collect();
    let others: BTreeSet<char> = (0..count)
        .flat_map(own)
        .filter(|one| !mine.contains(one))
        .collect();
    // The first language's own are every one's, where the pack does not say otherwise.
    let first = if place == 0 || file.maybe("first_block_all") != Some(0) {
        each
    } else {
        0
    };
    let block = if place == 0 {
        0..0
    } else {
        shared + place * each..shared + (place + 1) * each
    };
    let known = |at: &usize| {
        let piece = file.pieces.get(*at);
        piece.is_some_and(|piece| !piece.chars().any(|one| others.contains(&one)))
    };
    let all = (0..shared + first).chain(block).filter(known);
    let all = all.map(|at| u32::try_from(at).map_err(|error| error.to_string().into()));
    all.collect()
}

/// The words `written` spells: a piece that begins with a low line begins one, any other goes on with it.
pub(crate) fn words(pieces: &[String], written: &[Written]) -> Vec<Word> {
    let mut words: Vec<Word> = Vec::new();
    for Written { piece, at } in written {
        let text = usize::try_from(*piece).ok().and_then(|at| pieces.get(at));
        // What is written so tells the net something, and is no text.
        let told = |text: &&String| text.starts_with('<') && text.ends_with('>');
        let Some(piece) = text.filter(|text| *piece != FINISHED && !told(text)) else {
            continue;
        };
        let begins = piece.strip_prefix('▁');
        match (begins, words.last_mut()) {
            (None, Some(word)) => {
                word.text.push_str(piece);
                word.to = *at;
            }
            _ => words.push(Word {
                text: begins.unwrap_or(piece).replace('▁', ""),
                from: *at,
                to: *at,
            }),
        }
    }
    words.retain(|word| !word.text.is_empty());
    words
}

/// The first letter a capital one, as a sentence begins; a number before it is left alone.
pub(crate) fn raised(word: &str) -> String {
    let mut before = true;
    let mut out = String::with_capacity(word.len());
    for one in word.chars() {
        if before && one.is_alphanumeric() {
            before = false;
            out.extend(one.to_uppercase());
        } else {
            out.push(one);
        }
    }
    out
}

/// `word` as it is compared: its letters and digits alone, all of them small.
pub(crate) fn bare(word: &str) -> String {
    let small = word.chars().flat_map(char::to_lowercase);
    small.filter(|one| one.is_alphanumeric()).collect()
}

/// The quotes of a text turned the way they stand, before a word or after one, and those that have no other left out: the net
/// puts them where they belong and often faces them the wrong way.
fn paired(text: &str) -> String {
    let all: Vec<char> = text.chars().collect();
    let mut kept: Vec<Option<char>> = Vec::with_capacity(all.len());
    let mut open = Vec::new();
    for (at, one) in all.iter().enumerate() {
        if !QUOTES.contains(one) {
            kept.push(Some(*one));
            continue;
        }
        let word = |one: Option<&char>| one.is_some_and(|one| one.is_alphanumeric());
        let after = all[at + 1..].iter().find(|one| !QUOTES.contains(one));
        let opens = word(after) && !word(all[..at].iter().rfind(|one| !QUOTES.contains(one)));
        if opens {
            open.push(at);
            kept.push(Some(QUOTES[0]));
        } else {
            kept.push(open.pop().map(|_| QUOTES[1]));
        }
    }
    for at in open {
        kept[at] = None;
    }
    let text: String = kept.into_iter().flatten().collect();
    text.split(' ')
        .filter(|word| !word.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pieces_make_words_and_what_is_no_text_is_left_out() {
        let mut pieces = ["<blk>", "▁", "▁pri", "vet", ",", "<other>", "▁mir"]
            .map(String::from)
            .to_vec();
        pieces.resize(13, "\"".to_owned());
        let written = [(2, 3), (3, 5), (4, 9), (5, 10), (6, 12), (12, 13), (1, 14)];
        let written = written.map(|(piece, at)| Written { piece, at });
        let word = |text: &str, from, to| Word {
            text: text.to_owned(),
            from,
            to,
        };
        assert_eq!(
            words(&pieces, &written),
            [word("privet,", 3, 9), word("mir", 12, 12)]
        );
    }

    #[test]
    fn quotes_stand_in_pairs_and_face_their_words() {
        for (is, wanted) in [
            ("Проект «Кто сверху", "Проект Кто сверху"),
            ("Фильм Одиссея» собрал", "Фильм Одиссея собрал"),
            ("фильм »Одиссея« собрал", "фильм «Одиссея» собрал"),
            ("«Да», сказал он", "«Да», сказал он"),
            ("сказал « да", "сказал да"),
        ] {
            assert_eq!(paired(is), wanted);
        }
    }

    #[test]
    fn a_sentence_ends_as_its_language_has_it() {
        let language = Language {
            place: 0,
            pieces: vec![0],
            stop: '。',
            quotes: Some(['「', '」']),
            ends: "。？".to_owned(),
            trails: "，".to_owned(),
        };
        assert!(language.ends("好。") && language.ends("да?»") && !language.ends("так,"));
        assert_eq!(language.ended("然后，"), "然后。");
        assert_eq!(language.quoted("«a»"), "「a」");
        assert_eq!([raised("«привет»"), raised("20th")], ["«Привет»", "20th"]);
        assert_eq!(bare("Да-да!"), "дада");
    }
}
