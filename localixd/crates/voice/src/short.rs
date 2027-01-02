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
    /// The start in the language it is a word in; none, where it is a word in none, or nobody wants to hear of it any more.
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
            if self.over.forgotten()? {
                return Ok(None);
            }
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
    use std::path::{Path, PathBuf};
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::mpsc::sync_channel;

    use localixd_contracts::ext::voice::VoiceSource;
    use localixd_contracts::hearing::Asked;
    use localixd_nets::files::{Files, Source};

    use super::*;
    use crate::hearing::Over;
    use crate::models::Shelf;
    use crate::start::Answered;

    /// Files as they are in a folder, each pack of them another name of the one there; whoever begins to read one is heard.
    struct Read(PathBuf, Over, Arc<AtomicUsize>);

    impl Files for Read {
        fn open(&self, name: &str) -> std::io::Result<Source> {
            if self.0.join(name).is_file() {
                return self.0.open(name);
            }
            let source = self.0.open("en-ru-uk.tzf")?;
            let (over, read) = (self.1.clone(), Arc::clone(&self.2));
            let bytes = Counted(source.bytes, Some((over, read)));
            Ok(Source {
                bytes: Box::new(bytes),
                long: source.long,
            })
        }

        fn damaged(&self, name: &str) {
            panic!("{name} is as it was");
        }
    }

    /// Bytes of which the first counts, and ends the voice.
    struct Counted(
        Box<dyn std::io::Read + Send>,
        Option<(Over, Arc<AtomicUsize>)>,
    );

    impl std::io::Read for Counted {
        fn read(&mut self, into: &mut [u8]) -> std::io::Result<usize> {
            if let Some((over, read)) = self.1.take() {
                over.forget();
                read.fetch_add(1, Ordering::Relaxed);
            }
            self.0.read(into)
        }
    }

    /// Each language is some 50 ms of work, and a pack to read before it.
    #[test]
    fn a_voice_nobody_wants_any_more_is_tried_in_no_other_language() {
        let files = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/voice-files");
        if !files.join("en-ru-uk.tzf").is_file() {
            eprintln!("left out: no models here (scripts/voice-files brings them)");
            return;
        }
        let (over, read) = (Over::default(), Arc::default());
        let of = Read(files, over.clone(), Arc::clone(&read));
        let languages = ["en", "ru", "uk"].map(|code| Spoken {
            code: code.to_owned().try_into().unwrap(),
            file: format!("{code}.tzf"),
            ends: None,
        });
        let models = Shelf::new(Arc::new(of)).places(&languages).leased();
        let asked = Asked {
            voice: 1,
            source: VoiceSource::Client,
            languages: languages.to_vec(),
            phrases: Vec::new(),
        };
        let (_to, parts) = sync_channel(1);
        let answered = Answered::default();
        let voice = Voice {
            asked: &asked,
            models: &models,
            parts: &parts,
            over: &over,
            answered: &answered,
            say: &|_| {},
        };
        let mut start = Start::new(false, false, &answered);
        start.hold(&vec![0.0; 16_000]).unwrap();
        assert!(
            voice
                .answers(&start, &asked.languages[0])
                .unwrap()
                .is_none()
        );
        assert_eq!(read.load(Ordering::Relaxed), 1);
    }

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
