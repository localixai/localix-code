//! A text as the nets read it: letters apart from their marks, signs nobody says taken out, a sentence at a time.
use unicode_normalization::UnicodeNormalization as _;
use unicode_normalization::char::is_combining_mark;

/// A longer sentence is cut at a comma or a space, or where there is neither between two letters: the nets lose their way in it.
/// It is told in signs as the nets read them, of which a letter may be many.
const LONGEST: usize = 220;
/// The first sentence is said up to a comma once it is so long, where so much of it follows: its beginning is heard while the
/// rest of it is worked out.
const SOON: usize = 32;
const AFTER: usize = 16;
/// Marks a sentence may be parted after.
pub(crate) const PARTS: [char; 9] = [',', ';', ':', '、', '，', '；', '：', '،', '؛'];
/// Marks that end a sentence, and those of them no space comes after; no name has one.
const ENDS: [char; 8] = ['。', '｡', '！', '？', '؟', '۔', '।', '॥'];
const CLOSE: [char; 4] = ['。', '｡', '！', '？'];
/// What may still come after such a mark before the next sentence.
const CLOSES: [char; 6] = ['」', '』', '）', '】', '"', '\''];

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
    let bare = word.trim_end_matches(CLOSES);
    bare.ends_with(ENDS) || word.ends_with(['.', '!', '?', '…']) && word.chars().count() > 2
}

/// How many signs the nets read of it.
fn long(text: &str) -> usize {
    text.nfkd().count()
}

/// How much of `word` is taken at once: up to a mark no space comes after, and no more than a sentence may be long.
fn first(word: &str) -> usize {
    let (mut signs, mut safe, mut closed) = (0, 0, false);
    for (at, sign) in word.char_indices() {
        let goes_on = is_combining_mark(sign);
        if !goes_on {
            safe = at;
        }
        if closed && !goes_on && !CLOSE.contains(&sign) && !CLOSES.contains(&sign) {
            return at;
        }
        signs += std::iter::once(sign).nfkd().count();
        if signs > LONGEST {
            // A letter is not parted from its marks, unless it alone has more of them than can be.
            return if safe == 0 { at } else { safe };
        }
        closed |= CLOSE.contains(&sign) || sign == '、' || sign == '，';
    }
    word.len()
}

/// A line as its words, each with whether a space comes before it. Where a language writes none, a word is what stands between
/// two marks.
fn words(line: &str) -> impl Iterator<Item = (&str, bool)> + Clone {
    line.split_whitespace().flat_map(|word| {
        let mut rest = word;
        std::iter::from_fn(move || {
            let apart = rest.len() == word.len();
            let (now, left) = rest.split_at(first(rest));
            rest = left;
            (!now.is_empty()).then_some((now, apart))
        })
    })
}

/// The sentences of a text, none of them too long, and the first in two where it can be.
#[must_use]
pub fn sentences(text: &str) -> Vec<String> {
    let mut all = Vec::new();
    let mut say = |said: &mut String| {
        let said = std::mem::take(said);
        if said.chars().any(char::is_alphanumeric) {
            all.push(said);
        }
        !all.is_empty()
    };
    let mut begun = false;
    for line in text.lines() {
        let line: String = line.chars().filter_map(plain).collect();
        let (mut now, mut signs) = (String::new(), 0);
        let mut words = words(&line).peekable();
        while let Some((word, apart)) = words.next() {
            let more = long(word);
            if signs + usize::from(apart) + more > LONGEST {
                (begun, signs) = (say(&mut now), 0);
            }
            if apart && !now.is_empty() {
                now.push(' ');
                signs += 1;
            }
            now.push_str(word);
            signs += more;
            let parts = word.ends_with(PARTS);
            let soon = || {
                let mut left = 0;
                let rest = words.clone().find(|(word, _)| {
                    left += long(word) + 1;
                    left > AFTER || ends(word)
                });
                rest.is_some() && left > AFTER
            };
            if ends(word)
                || (parts && (signs > LONGEST / 2 || (!begun && signs >= SOON && soon())))
                || words.peek().is_none()
            {
                (begun, signs) = (say(&mut now), 0);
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

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken expectation is the test's failure"
)]
mod tests {
    use super::*;

    /// A sentence ends in the marks of its language, whether or not a space follows; what has neither is cut where it can be.
    #[test]
    fn no_sentence_is_longer_than_the_nets_take_in_any_language() {
        let (mark, holy) = ("\u{301}", "\u{fdfa}");
        for (text, least) in [
            ("はい。".repeat(600), 600),
            ("「本当ですか？」そうです！".repeat(100), 200),
            ("あ".repeat(2_000), 9),
            ("とても長い文が、".repeat(200), 8),
            ("안녕하세요 반갑습니다 ".repeat(150), 8),
            ("안녕하세요".repeat(300), 8),
            ("كِتَابٌ جَمِيلٌ ".repeat(120), 8),
            ("كِتَابٌ".repeat(250), 8),
            ("هل أنت هنا؟ نعم. ".repeat(50), 100),
            ("क्या यह ठीक है। हाँ। ".repeat(50), 100),
            (format!("e{mark}").repeat(1_000), 9),
            (holy.repeat(300), 9),
        ] {
            let all = sentences(&text);
            let begins = text.chars().take(12).collect::<String>();
            assert!(all.len() >= least, "{begins}: {}", all.len());
            for one in &all {
                assert!(
                    one.nfkd().count() <= LONGEST,
                    "{begins}: {}",
                    one.nfkd().count()
                );
            }
            let bare = |text: &str| text.split_whitespace().collect::<String>();
            let whole: String = text.chars().filter_map(plain).collect();
            assert_eq!(bare(&all.concat()), bare(&whole), "{begins}");
            let cut = all.iter().filter(|one| one.starts_with(is_combining_mark));
            assert_eq!(cut.count(), 0, "{begins}");
        }
        // A letter with more marks than can be is cut all the same.
        let marked = sentences(&format!("e{}", mark.repeat(1_999)));
        assert!(marked.iter().all(|one| long(one) <= LONGEST), "{marked:?}");
    }
}
