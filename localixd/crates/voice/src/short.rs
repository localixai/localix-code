//! A start of a word or two, mostly an answer: too little speech to tell its language by, which is named
//! wrong for one word in three. It is heard in each language that may be spoken, and the one it is a
//! word in is the person's: the talk that heard it goes on with the voice.

use localixd_contracts::ext::voice::VoicePhrase;
use localixd_contracts::hearing::Spoken;

use crate::fault::Fell;
use crate::hearing::{Opening, Voice};
use crate::start::Start;

/// In so many languages at most: each is some 50 ms of work.
const TRIED: usize = 4;

/// How well what was heard in a language stands for it, the best the greatest: one of what was likely
/// to be said; a word, in the likeliest language and then in another; nothing at all.
fn stands(text: &str, phrases: &[VoicePhrase], likeliest: bool) -> (bool, bool, bool) {
    let said = bare(text);
    let expected = phrases.iter().any(|phrase| bare(phrase.as_str()) == said);
    (!said.is_empty() && expected, !said.is_empty(), likeliest)
}

/// The words alone, as they are compared.
fn bare(text: &str) -> String {
    let words = text.split(|sign: char| !sign.is_alphanumeric());
    let words: Vec<String> = words
        .filter(|word| !word.is_empty())
        .map(str::to_lowercase)
        .collect();
    words.join(" ")
}

impl<'a> Voice<'a> {
    /// The start in the language it is a word in; none, where it is a word in none.
    ///
    /// # Errors
    /// It is a word in none, and there is one it could not be heard in.
    pub(crate) fn answers(
        &self,
        start: &Start,
        likeliest: &'a Spoken,
    ) -> Result<Option<Opening<'a>>, Fell> {
        let phrases = &self.asked.phrases;
        let (mut best, mut fell) = ((stands("", phrases, true), None), None);
        let others = self.asked.languages.iter();
        let others = others.filter(|spoken| *spoken != likeliest);
        for spoken in std::iter::once(likeliest).chain(others).take(TRIED) {
            // One that cannot be heard in takes nothing from a word in another.
            let mut talk = match self.begin(spoken, &start.sound) {
                Ok(talk) => talk,
                Err(why) => {
                    fell.get_or_insert(why);
                    continue;
                }
            };
            // Nothing more may come for a while: what is there already is heard to its end.
            let text = if start.finishing {
                talk.finish()
            } else {
                talk.now()
            };
            let stood = stands(&text, phrases, spoken == likeliest);
            if stood > best.0 {
                let begun = Some(Box::new(talk));
                best = (stood, Some(Opening { spoken, begun }));
            }
            // Nothing stands before an answer that was expected.
            if stood.0 {
                break;
            }
        }
        match (best.1, fell) {
            (None, Some(why)) => Err(why),
            (best, _) => Ok(best),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_expected_word_stands_before_a_likelier_language_and_any_word_before_none() {
        let phrases = [VoicePhrase::try_from("Yes".to_owned()).unwrap()];
        let of = |text, likeliest| stands(text, &phrases, likeliest);
        assert!(of("Yes.", false) > of("Я.", true));
        assert!(of("Стоп", true) > of("Stop", false));
        assert!(of("Stop", false) > of("", true));
        assert_eq!(of("…", true), of("", true));
    }
}
