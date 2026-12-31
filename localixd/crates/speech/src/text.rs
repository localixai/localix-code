//! A text as the nets read it: letters apart from their marks, signs nobody says taken out, a sentence at a time.
use unicode_normalization::UnicodeNormalization as _;

/// A longer sentence is cut at a comma or a space: the nets lose their way in it.
const LONGEST: usize = 220;
/// The first sentence is said up to a comma once it is so long, where so much of it follows: its beginning is heard while the
/// rest of it is worked out.
const SOON: usize = 32;
const AFTER: usize = 16;
/// Marks a sentence may be parted after.
pub(crate) const PARTS: [char; 3] = [',', ';', ':'];

fn plain(sign: char) -> Option<char> {
    Some(match sign {
        '–' | '‑' | '—' => '-',
        '“' | '”' | '«' | '»' => '"',
        '‘' | '’' | '´' | '`' => '\'',
        '_' | '[' | ']' | '|' | '/' | '#' | '→' | '←' | '*' | '\\' => ' ',
        '♥'
        | '☆'
        | '♡'
        | '©'
        | '\u{2600}'..='\u{27bf}'
        | '\u{1f000}'..='\u{1faff}'
        | '\u{fe0f}' => return None,
        sign => sign,
    })
}

/// Whether a sentence ends with this word: a letter with a dot is somebody's name.
fn ends(word: &str) -> bool {
    word.ends_with(['.', '!', '?', '…']) && word.chars().count() > 2
}

/// The sentences of a text, none of them too long, and the first in two where it can be.
#[must_use]
pub fn sentences(text: &str) -> Vec<String> {
    let mut all = Vec::new();
    for line in text.lines() {
        let line: String = line.chars().filter_map(plain).collect();
        let mut now = String::new();
        let mut words = line.split_whitespace().peekable();
        while let Some(word) = words.next() {
            if !now.is_empty() {
                now.push(' ');
            }
            now.push_str(word);
            let long = now.chars().count();
            let parts = word.ends_with(PARTS);
            let soon = || {
                let mut left = 0;
                let rest = words.clone().find(|word| {
                    left += word.chars().count() + 1;
                    left > AFTER || ends(word)
                });
                rest.is_some() && left > AFTER
            };
            if ends(word)
                || long > LONGEST
                || (parts && (long > LONGEST / 2 || (all.is_empty() && long >= SOON && soon())))
                || words.peek().is_none()
            {
                let said = std::mem::take(&mut now);
                if said.chars().any(char::is_alphanumeric) {
                    all.push(said);
                }
            }
        }
    }
    all
}

/// The sentence between the marks of its language, a number for each sign; one the nets do not know is left out.
#[must_use]
pub(crate) fn signs(sentence: &str, language: &str, known: &[i64]) -> Vec<i64> {
    let ends = sentence.ends_with(|sign: char| !sign.is_alphanumeric());
    let whole = format!(
        "<{language}>{sentence}{}</{language}>",
        if ends { "" } else { "." }
    );
    whole
        .nfkd()
        .filter_map(|sign| known.get(sign as usize).copied().filter(|&at| at >= 0))
        .collect()
}
