//! A phrase as it is heard, over the real pack where `scripts/voice-files` brought it; what needs no net is asked of the parts
//! alone (`sentence.rs`).

use std::path::{Path, PathBuf};

use localixd_nets::files::Files as _;

use super::*;

/// The folder of the models; none, the test says that it is left out.
fn files() -> Option<PathBuf> {
    let files = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/voice-files");
    let here = files.join("en-ru-uk.tzf").is_file();
    if !here {
        eprintln!("left out: no models here (scripts/voice-files brings them)");
    }
    here.then_some(files)
}

/// `name` as samples, from its first loud one on.
fn sound(files: &Path, name: &str) -> Vec<f32> {
    let bytes = std::fs::read(files.join(format!("{name}.pcm"))).unwrap();
    let sound = crate::voices::samples(&bytes);
    let begins = sound.iter().position(|one| one.abs() > 0.02).unwrap();
    sound[begins..].to_vec()
}

fn models(files: &Path) -> (Pack, Pauses) {
    let pauses = std::fs::read(files.join("silero_vad.onnx")).unwrap();
    let pack = Pack::open(files.to_owned().open("en-ru-uk.tzf").unwrap()).unwrap();
    (pack, Pauses::read(&pauses).unwrap())
}

fn spoken(code: &str) -> Spoken {
    Spoken {
        code: code.to_owned().try_into().unwrap(),
        file: String::new(),
        ends: Some(70),
    }
}

/// An eighth of a second, let go at once: too short to be asked before more comes, and nothing does.
#[test]
fn a_word_shorter_than_a_net_is_asked_of_is_heard_when_nothing_comes_after_it() {
    let Some(files) = files() else { return };
    let (pack, pauses) = models(&files);
    let word = sound(&files, "yes")[..3 * MOMENT].to_vec();
    let mut talk = Talk::new(&pack, &pauses, &spoken("en"), &[]).unwrap();
    talk.push(&word);
    assert_eq!(talk.finish(), "Yes.");

    // And when only silence does.
    let mut talk = Talk::new(&pack, &pauses, &spoken("en"), &[]).unwrap();
    talk.push(&[word, vec![0.0; 15 * MOMENT]].concat());
    assert_eq!(talk.text(), "Yes.");
}

/// A hearing that took long puts the next one off, and the last words are said before that is due.
#[test]
fn whether_somebody_has_finished_is_told_of_all_they_said() {
    let Some(files) = files() else { return };
    let (pack, pauses) = models(&files);
    let sentence = sound(&files, "en");
    let ends = sentence.iter().rposition(|one| one.abs() > 0.02).unwrap();
    let mut talk = Talk::new(&pack, &pauses, &spoken("en"), &[]).unwrap();
    talk.push(&sentence[..ends - 12 * MOMENT]);
    talk.next = talk.end() + 60;
    let before = talk.text();
    let mut rest = sentence[ends - 12 * MOMENT..ends].to_vec();
    rest.resize(rest.len() + 40 * MOMENT, 0.0);
    for part in rest.chunks(MOMENT) {
        talk.push(part);
        if talk.done().is_some() {
            break;
        }
    }
    assert!(talk.done().is_some());
    let told = talk.text();
    assert_eq!(told, talk.finish());
    assert_ne!(told, before);
}

/// A moment may hold two looks at the sound: one that is speech is not lost to one after it that is not.
#[test]
fn somebody_who_speaks_in_a_part_of_a_moment_speaks_in_it() {
    let mut speaks = false;
    let mut of = |likely: &[f32]| {
        let spoke = voiced(&mut speaks, [0.5, 0.35], likely.iter().copied());
        (spoke, speaks)
    };
    assert_eq!(of(&[0.4]), (false, false));
    assert_eq!(of(&[0.6, 0.2]), (true, false));
    assert_eq!(of(&[0.2, 0.6]), (true, true));
    assert_eq!(of(&[0.4]), (true, true));
    // What was said in the moment before is not said in this one.
    assert_eq!(of(&[0.3, 0.1]), (false, false));
    assert_eq!(of(&[]), (false, false));
}

/// Two hearings agree on "don't go" and a third writes "go" alone, so the first stays: whether they have finished is asked of both.
#[test]
fn what_is_asked_whether_it_is_finished_is_the_words_that_are_shown() {
    let Some(files) = files() else { return };
    let (pack, pauses) = models(&files);
    let mut talk = Talk::new(&pack, &pauses, &spoken("en"), &[]).unwrap();
    let word = |text: &str, from, to| Word {
        text: text.to_owned(),
        from,
        to,
    };
    let pieces = |all: &[(u32, usize)]| -> Vec<Written> {
        all.iter()
            .map(|(piece, at)| Written {
                piece: *piece,
                at: *at,
            })
            .collect()
    };
    // The first is of a sentence before.
    let whole = [(7, 20), (30, 50), (31, 52), (40, 80)];
    for _ in 0..2 {
        talk.written(
            vec![word("don't", 50, 52), word("go", 80, 80)],
            pieces(&whole),
            30,
        );
    }
    talk.written(vec![word("go", 80, 80)], pieces(&[(8, 21), (40, 80)]), 30);
    assert_eq!(talk.open(), "Don't go");
    assert_eq!(talk.wrote, pieces(&whole));
    // One that writes nothing leaves both as they were.
    talk.written(Vec::new(), Vec::new(), 30);
    assert_eq!(
        (talk.open(), &talk.wrote),
        ("Don't go".to_owned(), &pieces(&whole))
    );
    // And one that writes all of them anew is what stands.
    let anew = [(30, 50), (32, 53), (41, 81)];
    talk.written(
        vec![word("don't", 50, 53), word("go.", 81, 81)],
        pieces(&anew),
        30,
    );
    assert_eq!(talk.wrote, pieces(&anew));
}
