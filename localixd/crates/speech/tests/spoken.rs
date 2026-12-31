//! The nets of a voice held to another program's arithmetic, and the voice itself. Every step the nets are made of is checked
//! everywhere, by a small net of all of them (`fixtures/steps.py`); a whole sentence is spoken where `scripts/speech-files`
//! brought the voice, and where it did not the test says that it was left out.

#![allow(
    clippy::panic,
    clippy::unwrap_used,
    clippy::print_stderr,
    reason = "test code: a broken expectation is the test's failure"
)]

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

use localixd_nets::guard::guarded;
use localixd_speech::{FILES, Net, RATE, Speaker, Tensor, sentences};

/// Panics that were written out.
static WRITTEN: AtomicUsize = AtomicUsize::new(0);

const STEPS: &[u8] = include_bytes!("fixtures/steps.onnx");
const TRUTH: &[u8] = include_bytes!("fixtures/steps.truth");

fn given() -> [(&'static str, Tensor); 3] {
    let count = |first: f32| {
        let all = (0_u8..48).map(|at| (f32::from(at) - first) / 8.0 + 0.01);
        Tensor::real(vec![2, 4, 6], all.collect())
    };
    [
        ("sound", count(20.0)),
        ("other", count(3.0)),
        ("signs", Tensor::whole(vec![2, 3], (0..6).collect())),
    ]
}

#[test]
fn every_step_is_what_another_runtime_makes_of_it() {
    let made = Net::read(STEPS).unwrap().run(given()).unwrap();
    let truth = TRUTH.as_chunks().0.iter().map(|it| f32::from_le_bytes(*it));
    let truth: Vec<f32> = truth.collect();
    let made = made.reals().unwrap();
    assert_eq!(made.len(), truth.len());
    for (at, (made, truth)) in made.iter().zip(&truth).enumerate() {
        let off = (made - truth).abs();
        assert!(
            off <= 2e-5 * truth.abs().max(1.0),
            "number {at} is {made}, not {truth}"
        );
    }
}

#[test]
fn a_file_cut_short_is_refused_and_an_input_left_out_is_named() {
    for end in (0..STEPS.len()).step_by(97) {
        // A file that ends between two parts of it is a net of what came; it is never a panic.
        if let Ok(net) = Net::read(&STEPS[..end]) {
            drop(net.run(given()));
        }
    }
    let [sound, ..] = given();
    let fell = Net::read(STEPS).unwrap().run([sound]).unwrap_err();
    assert!(fell.to_string().contains("missing"), "{fell}");
}

#[test]
fn a_text_is_said_a_sentence_at_a_time_without_the_signs_nobody_says() {
    let said = sentences("**Готово.** Тесты прошли — все 3.5 тысячи!\n\n- `main` → next\n---\n🎉");
    assert_eq!(
        said,
        ["Готово.", "Тесты прошли - все 3.5 тысячи!", "- 'main' next"]
    );
    let long = sentences(&"слово ".repeat(200));
    assert!(long.len() > 3 && long.iter().all(|it| it.chars().count() < 240));
    assert_eq!(sentences(" \n ... "), Vec::<String>::new());
}

/// Its beginning is heard while the rest is worked out: once, where both parts are long enough to be said by themselves.
#[test]
fn the_first_sentence_is_said_in_two_where_it_can_be() {
    let long = "I found the reason, as you said: the timer was armed twice, so it fired again.";
    let parts = [
        "I found the reason, as you said:",
        "the timer was armed twice, so it fired again.",
    ];
    assert_eq!(sentences(long), parts);
    let twice = [&parts[..], &[long]].concat();
    assert_eq!(sentences(&format!("{long} {long}")), twice);
    for whole in [
        "Yes, that works, and it is fast.",
        "The tests pass on every machine, too.",
        "The tests pass on every machine, too. And so do the others, all of them.",
    ] {
        assert!(whole.starts_with(&sentences(whole)[0]));
        assert!(sentences(whole)[0].ends_with('.'), "{whole}");
    }
}

/// The voice's files, where they are.
fn files() -> Option<PathBuf> {
    let files = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/speech-files");
    let here = FILES.iter().all(|name| files.join(name).is_file());
    if !here {
        eprintln!("left out: no voice here (scripts/speech-files brings it)");
    }
    here.then_some(files)
}

#[test]
fn a_sentence_lasts_as_long_as_a_person_takes_and_is_not_silence() {
    let Some(files) = files() else { return };
    // What is written of a panic, before anything speaks: the last of this test.
    std::panic::set_hook(Box::new(|_| {
        WRITTEN.fetch_add(1, Ordering::Relaxed);
    }));
    let speaker = Speaker::open(&files).unwrap();
    for (name, language, sentence) in [
        (
            "F1",
            "ru",
            "Тесты прошли, осталось проверить вход на телефоне.",
        ),
        ("M1", "en", "All the tests pass."),
    ] {
        let manner = Speaker::manner(&files, name).unwrap();
        let sound = speaker
            .say(sentence, language, &manner, || true)
            .unwrap()
            .unwrap();
        let seconds = sound.len() / RATE as usize;
        assert!((1..6).contains(&seconds), "{seconds} s");
        let loudest = sound.iter().fold(0.0_f32, |most, it| most.max(it.abs()));
        assert!((0.05..=1.0).contains(&loudest), "{loudest}");
        assert_eq!(speaker.say(sentence, language, &manner, || false), Ok(None));
    }

    // S7: a panic as it is computed, on a thread of its own, writes nothing out and is an error that says where.
    let manner = Speaker::manner(&files, "F1").unwrap();
    let fell = guarded(|| speaker.say("Yes.", "en", &manner, || panic!("open the door")));
    let why = fell.unwrap().unwrap_err().to_string();
    assert!(why.contains("spoken.rs") && !why.contains("door"), "{why}");
    assert_eq!(WRITTEN.load(Ordering::Relaxed), 0);
}
