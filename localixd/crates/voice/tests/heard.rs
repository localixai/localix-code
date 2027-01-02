//! A voice heard by the port as the shell has it. What needs no model runs everywhere; what hears
//! real sentences with the real models runs where `scripts/voice-files` brought them, and says that
//! it was left out where it did not. No test opens a microphone.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::print_stderr,
    reason = "test code: a broken expectation is the test's failure"
)]

use std::path::Path;

use localixd_contracts::ext::voice::VoiceEnd;
use localixd_contracts::hearing::{Hearing as _, Order, Said};

#[path = "heard/rig.rs"]
mod rig;

use rig::{PACK, Rig, WITHIN, asked, expecting, files, of, sentence};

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

/// However its sound is cut into packets and however long nobody speaks after it, a word an eighth of a second long is the text.
#[test]
fn a_word_too_brief_for_a_pause_is_heard_at_the_end_whatever_came_after_it() {
    let Some(files) = files() else { return };
    let mut rig = Rig::over(&files);
    let yes = sentence(&files, "yes");
    let loud = |two: &[u8]| i16::from_le_bytes([two[0], two[1]]).unsigned_abs() > 655;
    let begins = 2 * yes.chunks(2).position(loud).unwrap();
    let word = &yes[begins..begins + 3 * 1_280];
    let mut voice = 0;
    for packet in [1_024, 3_200, 32_768] {
        for silence in [0, 32_000, 80_000, 96_000] {
            voice += 1;
            rig.order(asked(voice, &["en", "ru"], PACK));
            for sound in [word, &vec![0; silence]].concat().chunks(packet) {
                rig.order(Order::Sound {
                    voice,
                    samples: sound.to_vec().into(),
                });
            }
            rig.order(Order::Finish(voice));
            let heard = rig.finished(voice);
            let yes = ("Yes.".to_owned(), Some("en".to_owned()));
            assert_eq!(heard, yes, "{silence} after it, {packet} at a time");
        }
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

/// English in the one pack and Russian in another, `other`, deleted once the voice is heard or before.
fn with_another(rig: &mut Rig, voice: u32, other: &Path, before: bool) {
    let name = other.file_name().unwrap().to_str().unwrap();
    let Order::Start(mut start) = asked(voice, &["en", "ru"], PACK) else {
        panic!("a voice begins")
    };
    name.clone_into(&mut start.languages[1].file);
    if before {
        std::fs::remove_file(other).unwrap();
    }
    rig.order(Order::Start(start));
    rig.sound(voice, &[0; 3_200]);
    while of(&rig.said.recv_timeout(WITHIN).unwrap()) != voice {}
    if !before {
        std::fs::remove_file(other).unwrap();
    }
}

/// Who takes a language away breaks no voice that may be spoken in it: it hears with what there was as it began, and where that is
/// not to be read, another language's word stands.
#[test]
fn a_pack_that_is_gone_breaks_no_voice_that_is_heard_in_another() {
    let Some(files) = files() else { return };
    let folder = std::env::temp_dir().join(format!("voices-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    for name in [PACK, "silero_vad.onnx", "tinylid.bin"] {
        std::fs::copy(files.join(name), folder.join(name)).unwrap();
    }
    let other = folder.join("ru.tzf");
    let mut rig = Rig::over(&folder);
    for (voice, name, before, heard) in [
        (1, "yes", true, ("Yes", "en")),
        (2, "yes", false, ("Yes", "en")),
        (3, "da", false, ("Да", "ru")),
    ] {
        std::fs::copy(files.join(PACK), &other).unwrap();
        // None of them is in memory.
        rig.order(Order::LetGo);
        with_another(&mut rig, voice, &other, before);
        rig.sound(voice, &[sentence(&files, name), vec![0; 24_000]].concat());
        rig.order(Order::Finish(voice));
        let (text, spoken) = rig.finished(voice);
        let text = text.trim_end_matches('.');
        assert_eq!(
            (text, spoken.as_deref()),
            (heard.0, Some(heard.1)),
            "{voice}"
        );
    }
    std::fs::remove_dir_all(&folder).unwrap();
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

/// How likely the speaker was said to have finished, the last time that was told of `sound` and a silence after it.
fn done(rig: &mut Rig, voice: u32, code: &str, sound: Vec<u8>) -> Option<f64> {
    rig.order(asked(voice, &[code], PACK));
    rig.sound(voice, &[sound, vec![0; 19_200]].concat());
    rig.order(Order::Finish(voice));
    let told = rig
        .last(voice)
        .1
        .into_iter()
        .rev()
        .find_map(|said| match said {
            Said::Heard { done, .. } => done,
            Said::Finished { .. } | Said::Ended { .. } => None,
        });
    told.map(|share| serde_json::to_value(share).unwrap().as_f64().unwrap())
}

#[test]
fn who_has_finished_is_told_from_who_is_thinking() {
    let Some(files) = files() else { return };
    let mut rig = Rig::over(&files);
    let sentences = [("en", "en", 70_000), ("ru", "ru", 90_000)];
    for (voice, (name, code, cut)) in (1..).step_by(2).zip(sentences) {
        let whole = sentence(&files, name);
        let half = whole[..cut].to_vec();
        let (whole, half) = (
            done(&mut rig, voice, code, whole),
            done(&mut rig, voice + 1, code, half),
        );
        let (Some(whole), Some(half)) = (whole, half) else {
            panic!("{name}: {whole:?} {half:?}")
        };
        assert!(half < 0.3 && whole > half + 0.2, "{name}: {whole} {half}");
    }
}
