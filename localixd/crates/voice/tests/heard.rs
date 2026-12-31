//! A voice heard by the port as the shell has it. What needs no model runs everywhere; what hears
//! real sentences with the real models runs where `scripts/voice-files` brought them, and says that
//! it was left out where it did not. No test opens a microphone.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::print_stderr,
    reason = "test code: a broken expectation is the test's failure"
)]

use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, sync_channel};
use std::time::Duration;

use localixd_contracts::ext::voice::{LanguageCode, VoiceEnd, VoiceSource};
use localixd_contracts::hearing::{Asked, Hearing as _, Order, Said, Spoken};
use localixd_voice::Voices;

/// Far longer than any word takes, on a busy machine and with nothing optimised.
const WITHIN: Duration = Duration::from_secs(120);
const PACK: &str = "en-ru-uk.tzf";

struct Rig {
    voices: Voices,
    said: Receiver<Said>,
    trouble: Receiver<String>,
}

/// The files, where they are.
fn files() -> Option<PathBuf> {
    let files = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/voice-files");
    let here = files.join(PACK).is_file();
    if !here {
        eprintln!("left out: no models here (scripts/voice-files brings them)");
    }
    here.then_some(files)
}

fn sentence(files: &Path, name: &str) -> Vec<u8> {
    std::fs::read(files.join(format!("{name}.pcm"))).unwrap()
}

fn asked(voice: u32, codes: &[&str], file: &str) -> Order {
    let languages = codes.iter().map(|code| Spoken {
        code: LanguageCode::try_from((*code).to_owned()).unwrap(),
        file: file.to_owned(),
    });
    Order::Start(Asked {
        voice,
        source: VoiceSource::Client,
        languages: languages.collect(),
        phrases: Vec::new(),
    })
}

/// One that is likely to say one of `phrases`, as to a question.
fn expecting(voice: u32, codes: &[&str], phrases: &[&str]) -> Order {
    let Order::Start(mut start) = asked(voice, codes, PACK) else {
        panic!("a voice begins")
    };
    let phrases = phrases.iter().map(|said| (*said).to_owned().try_into());
    start.phrases = phrases.collect::<Result<_, _>>().unwrap();
    Order::Start(start)
}

const fn of(said: &Said) -> u32 {
    match said {
        Said::Heard { voice, .. } | Said::Finished { voice, .. } | Said::Ended { voice, .. } => {
            *voice
        }
    }
}

impl Rig {
    fn over(folder: &Path) -> Self {
        Self::taken(folder, 10_000)
    }

    /// One whose voices wait once `most` of what they said was not taken.
    fn taken(folder: &Path, most: usize) -> Self {
        let (say, said) = sync_channel(most);
        let (tell, trouble) = sync_channel(100);
        let voices = Voices::new(
            folder.to_owned(),
            move |said| drop(say.send(said)),
            move |trouble| drop(tell.send(trouble)),
        );
        Self {
            voices,
            said,
            trouble,
        }
    }

    fn order(&mut self, order: Order) {
        self.voices.order(order).unwrap();
    }

    /// Gives a voice its sound a tenth of a second at a time, as a client does.
    fn sound(&mut self, voice: u32, sound: &[u8]) {
        for part in sound.chunks(3_200) {
            let samples = part.to_vec().into();
            self.order(Order::Sound { voice, samples });
        }
    }

    /// The last word on `voice`, and every one before it.
    fn last(&self, voice: u32) -> (Said, Vec<Said>) {
        let mut before = Vec::new();
        loop {
            let said = self.said.recv_timeout(WITHIN).unwrap();
            if of(&said) != voice {
                continue;
            }
            match said {
                Said::Heard { .. } => before.push(said),
                Said::Finished { .. } | Said::Ended { .. } => return (said, before),
            }
        }
    }

    fn finished(&self, voice: u32) -> (String, Option<String>) {
        match self.last(voice).0 {
            Said::Finished { text, language, .. } => {
                (text, language.map(|code| code.as_str().to_owned()))
            }
            other @ (Said::Heard { .. } | Said::Ended { .. }) => panic!("{other:?}"),
        }
    }
}

#[test]
fn a_missing_model_ends_its_voice_alone_and_says_which_file() {
    let mut rig = Rig::over(Path::new("/nonexistent"));
    for voice in 1..=20 {
        rig.order(asked(voice, &["fr"], "fr.tzf"));
        let ended = Said::Ended {
            voice,
            why: VoiceEnd::Broken,
        };
        assert_eq!(rig.last(voice).0, ended);
        let trouble = rig.trouble.recv_timeout(WITHIN).unwrap();
        assert!(trouble.contains("fr.tzf"), "{trouble}");
        // What comes for it after is nobody's.
        rig.sound(voice, &[0; 6_400]);
        rig.order(Order::Finish(voice));
        rig.order(Order::Cancel(voice));
    }
}

#[test]
fn a_model_is_named_by_a_plain_name_alone() {
    let mut rig = Rig::over(Path::new("/nonexistent"));
    rig.order(asked(1, &["fr"], "../fr.tzf"));
    assert!(matches!(rig.last(1).0, Said::Ended { .. }));
    let trouble = rig.trouble.recv_timeout(WITHIN).unwrap();
    assert!(trouble.contains("a file's name alone"), "{trouble}");
}

/// S6: neither what waits for a voice nor the voices that do not end grow past their bound.
#[test]
fn a_voice_that_stands_still_is_ended_and_no_more_are_heard_than_there_may_be() {
    let mut rig = Rig::taken(Path::new("/nonexistent"), 0);
    for voice in 1..=8 {
        // Each stands at its last word, which nobody takes.
        rig.order(asked(voice, &["fr"], "fr.tzf"));
    }
    let ninth = rig.voices.order(asked(9, &["fr"], "fr.tzf"));
    assert_eq!(ninth, Err(VoiceEnd::Broken));
    let sound = || Order::Sound {
        voice: 1,
        samples: vec![0; 2].into(),
    };
    let given = (0..10_000).position(|_| rig.voices.order(sound()).is_err());
    assert_eq!(given, Some(1024));
    assert_eq!(rig.voices.order(sound()), Ok(()), "it is over");
    let ended = (0..8).map(|_| of(&rig.said.recv_timeout(WITHIN).unwrap()));
    let mut ended: Vec<u32> = ended.collect();
    ended.sort_unstable();
    assert_eq!(ended, [1, 2, 3, 4, 5, 6, 7, 8]);
}

#[test]
fn two_people_speak_at_once_each_in_their_own_language() {
    let Some(files) = files() else { return };
    let mut rig = Rig::over(&files);
    rig.order(asked(1, &["en", "ru"], PACK));
    rig.order(asked(2, &["en", "ru"], PACK));
    rig.sound(1, &sentence(&files, "ru"));
    rig.sound(2, &sentence(&files, "en"));
    rig.order(Order::Finish(1));
    let (russian, spoken) = rig.finished(1);
    assert_eq!(spoken.as_deref(), Some("ru"));
    let begins = russian.starts_with("Привет, добавь, пожалуйста, голосовой ввод");
    assert!(begins, "{russian}");
    rig.order(Order::Finish(2));
    let (english, spoken) = rig.finished(2);
    assert_eq!(spoken.as_deref(), Some("en"));
    assert!(english.contains("refactor the session store"), "{english}");
    assert!(!english.ends_with("..."), "{english}");
}

/// An answer is one short word: it is heard as the person falls silent, though it is too little speech to
/// wait for a second of, and nobody has said yet that the voice is over.
#[test]
fn one_short_word_is_heard_once_it_is_followed_by_silence() {
    let Some(files) = files() else { return };
    let mut rig = Rig::over(&files);
    for (voice, name, language, word) in [
        (1, "da", "ru", "да"),
        (2, "nenado", "ru", "не надо"),
        (3, "vtoroy", "ru", "второй"),
        (4, "yes", "en", "yes"),
        (5, "no", "en", "no"),
        (6, "second", "en", "second"),
    ] {
        rig.order(expecting(
            voice,
            &["en", "ru"],
            &["yes", "no", "да", "не надо"],
        ));
        rig.sound(voice, &[sentence(&files, name), vec![0; 48_000]].concat());
        rig.order(Order::Finish(voice));
        let (last, before) = rig.last(voice);
        let heard = before.iter().any(|said| match said {
            Said::Heard { settled, open, .. } => {
                format!("{settled} {open}").to_lowercase().contains(word)
            }
            Said::Finished { .. } | Said::Ended { .. } => false,
        });
        assert!(heard, "{name}: nothing before the end, then {last:?}");
        let Said::Finished {
            text,
            language: spoken,
            ..
        } = last
        else {
            panic!("{last:?}")
        };
        assert!(text.to_lowercase().contains(word), "{name}: {text}");
        assert_eq!(spoken.unwrap().as_str(), language, "{name}: {text}");
    }
}

/// The recogniser shows a lone "да" and takes it back as the voice ends: heard once more by itself, it
/// is the text.
#[test]
fn a_lone_word_that_was_taken_back_is_heard_once_more() {
    let Some(files) = files() else { return };
    let mut rig = Rig::over(&files);
    rig.order(asked(1, &["en", "ru"], PACK));
    // After ten seconds of nobody's voice, as who waits for a word hears it.
    let sound = [vec![0; 320_000], sentence(&files, "da"), vec![0; 24_000]];
    rig.sound(1, &sound.concat());
    rig.order(Order::Finish(1));
    let Said::Finished { text, .. } = rig.last(1).0 else {
        panic!("it is finished")
    };
    assert_eq!(text.trim_end_matches('.'), "Да");
}

#[test]
fn settled_words_only_grow() {
    let Some(files) = files() else { return };
    let mut rig = Rig::over(&files);
    let sentence = sentence(&files, "en");
    rig.order(asked(7, &["en", "ru"], PACK));
    rig.sound(7, &[&sentence[..], &vec![0; 64_000], &sentence].concat());
    rig.order(Order::Finish(7));
    let (_, before) = rig.last(7);
    let settled = before.iter().map(|said| match said {
        Said::Heard { settled, .. } => settled.as_str(),
        Said::Finished { .. } | Said::Ended { .. } => "",
    });
    let settled: Vec<&str> = settled.collect();
    assert!(settled.iter().any(|text| !text.is_empty()));
    let grows = |two: &[&str]| two.last().unwrap().starts_with(two.first().unwrap());
    assert!(settled.windows(2).all(grows));
}

#[test]
fn silence_is_no_words_in_no_language() {
    let Some(files) = files() else { return };
    let mut rig = Rig::over(&files);
    rig.order(asked(1, &["en", "ru"], PACK));
    rig.sound(1, &vec![0; 32_000]);
    rig.order(Order::Finish(1));
    assert_eq!(rig.finished(1), (String::new(), None));
}

#[test]
fn a_cancelled_voice_says_nothing_more_and_the_next_is_heard_after_the_models_were_let_go() {
    let Some(files) = files() else { return };
    let mut rig = Rig::over(&files);
    let sentence = sentence(&files, "ru");
    rig.order(asked(1, &["ru"], PACK));
    rig.sound(1, &sentence);
    rig.order(Order::Cancel(1));
    rig.order(Order::LetGo);
    rig.order(asked(2, &["ru"], PACK));
    rig.sound(2, &sentence);
    rig.order(Order::Finish(2));
    let mut last = None;
    while let Ok(said) = rig.said.recv_timeout(WITHIN) {
        let over = matches!(said, Said::Finished { .. } | Said::Ended { .. });
        assert!(
            !over || of(&said) == 2,
            "a cancelled voice has no last word"
        );
        if over {
            last = Some(said);
            break;
        }
    }
    assert!(matches!(last, Some(Said::Finished { .. })), "{last:?}");
}
