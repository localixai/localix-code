//! Texts said by the port as the shell has it: how many wait, what a new one waits for, and what stays of the nets. What needs
//! the nets runs where `scripts/speech-files` brought them, and says that it was left out where it did not. Nothing is played.

#![allow(
    clippy::unwrap_used,
    clippy::print_stderr,
    reason = "test code: a broken expectation is the test's failure"
)]

use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, SyncSender, sync_channel};
use std::time::Duration;

use localixd_contracts::ext::speech::VoiceSpeaker;
use localixd_contracts::ext::voice::VoiceEnd;
use localixd_contracts::saying::{SayOrder, Saying as _, Spoke, Text};
use localixd_nets::files::{Files, Source};
use localixd_speech::{FILES, Speeches};

/// Far longer than a sentence takes on a busy machine.
const WITHIN: Duration = Duration::from_secs(60);

/// What speaks over `folder`, and what it says once `most` of it was not taken.
fn speeches(folder: &Path, most: usize) -> (Speeches, Receiver<Spoke>) {
    let (tell, told) = sync_channel(most);
    let tell = move |spoke| drop(tell.send(spoke));
    let trouble = |why| eprintln!("trouble: {why}");
    (Speeches::new(folder.to_owned(), tell, trouble), told)
}

fn say(voice: u32, words: &str) -> SayOrder {
    SayOrder::Say(Text {
        voice,
        words: words.to_owned(),
        language: "en".to_owned().try_into().unwrap(),
        speaker: VoiceSpeaker::Female,
    })
}

fn files() -> Option<PathBuf> {
    let files = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/speech-files");
    let here = FILES.iter().all(|name| files.join(name).is_file());
    if !here {
        eprintln!("left out: no voice here (scripts/speech-files brings it)");
    }
    here.then_some(files)
}

/// Every text that is over, in the order of their numbers, and why.
fn over(told: &Receiver<Spoke>, count: usize) -> Vec<(u32, Option<VoiceEnd>)> {
    let of = |spoke| match spoke {
        Spoke::Over { voice, why } => Some((voice, why)),
        Spoke::Sound { .. } => None,
    };
    let mut over = Vec::new();
    while over.len() < count {
        over.extend(of(told.recv_timeout(WITHIN).unwrap()));
    }
    over.sort_unstable_by_key(|(voice, _)| *voice);
    over
}

/// S6: more than there are threads wait their turn, and so many and no more.
#[test]
fn a_text_waits_for_a_thread_and_no_more_wait_than_may() {
    // Each thread stands at its first text's end, which nobody takes.
    let (mut speeches, told) = speeches(Path::new("/nonexistent"), 0);
    for voice in 1..=12 {
        assert_eq!(speeches.order(say(voice, "word")), Ok(()), "{voice}");
    }
    let over: Vec<u32> = over(&told, 12).iter().map(|(voice, _)| *voice).collect();
    assert_eq!(over, (1..=12).collect::<Vec<_>>());
    let full = (13..1000).find(|voice| speeches.order(say(*voice, "word")).is_err());
    assert!(full.is_some_and(|voice| voice < 13 + 80), "{full:?}");
}

/// Four speak and one of them asks for another text again and again while its first is still worked out: those it gave up wait for
/// that thread until they fill it, and the last is taken by another.
#[test]
fn a_text_is_taken_while_any_thread_has_room_for_it() {
    // Each thread stands at its first text's end, which nobody takes.
    let (mut speeches, told) = speeches(Path::new("/nonexistent"), 0);
    for voice in 1..=4 {
        assert_eq!(speeches.order(say(voice, "word")), Ok(()), "{voice}");
    }
    let last = 4 + 40;
    for voice in 5..=last {
        let before = if voice == 5 { 1 } else { voice - 1 };
        speeches.order(SayOrder::Cancel(before)).unwrap();
        assert_eq!(speeches.order(say(voice, "word")), Ok(()), "{voice}");
    }
    let over = over(&told, usize::try_from(last).unwrap());
    // It was given up by nobody, and says why there is no sound of it.
    assert_eq!(over.last(), Some(&(last, Some(VoiceEnd::Broken))));
}

/// Files whose first is a net that is found at its last byte not to be the one that was installed; nobody has the others.
struct Spoilt(SyncSender<String>);

impl Files for Spoilt {
    fn open(&self, name: &str) -> std::io::Result<Source> {
        if name != FILES[0] {
            return Err(ErrorKind::NotFound.into());
        }
        let net = include_bytes!("fixtures/steps.onnx");
        Ok(Source {
            long: net.len(),
            bytes: Box::new(net.chain(NoMore)),
        })
    }

    fn damaged(&self, name: &str) {
        self.0.send(name.to_owned()).unwrap();
    }
}

struct NoMore;

impl Read for NoMore {
    fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
        Err(ErrorKind::InvalidData.into())
    }
}

/// A net is not spoken with before all of its file is known to be whole, and whoever keeps the files is told which was not.
#[test]
fn a_file_that_is_not_as_it_was_installed_is_said_to_be_so() {
    let (names, spoilt) = sync_channel(10);
    let (tell, told) = sync_channel(10);
    let tell = move |spoke| drop(tell.send(spoke));
    let mut speeches = Speeches::new(Spoilt(names), tell, |_| {});
    speeches.order(say(1, "Yes.")).unwrap();
    assert_eq!(over(&told, 1), [(1, Some(VoiceEnd::Broken))]);
    assert_eq!(spoilt.try_iter().collect::<Vec<_>>(), [FILES[0]]);
}

/// Who presses "speak" again and again hears the last one: those before are told to end, and end when they come to it.
#[test]
fn the_last_of_many_quick_texts_is_said() {
    let Some(files) = files() else { return };
    let (mut speeches, told) = speeches(&files, 1000);
    for voice in 1..=12 {
        let words = "The tests pass, and only the phone is left.";
        assert_eq!(speeches.order(say(voice, words)), Ok(()));
        if voice < 12 {
            speeches.order(SayOrder::Cancel(voice)).unwrap();
        }
    }
    let (mut sound, mut left) = (0, 12);
    while left > 0 {
        match told.recv_timeout(WITHIN).unwrap() {
            Spoke::Sound { voice, .. } => sound += usize::from(voice == 12),
            Spoke::Over { voice, why } => {
                assert_eq!(why, None, "{voice}");
                left -= 1;
            }
        }
    }
    assert!(sound > 0);
}

/// The nets, and who speaks, are read once for all texts and again after they were let go: a text finds them though their files are
/// gone.
#[test]
fn the_nets_stay_until_they_are_let_go() {
    let Some(files) = files() else { return };
    let folder = std::env::temp_dir().join(format!("speeches-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    for name in FILES.iter().chain(&["F1.json"]) {
        std::fs::copy(files.join(name), folder.join(name)).unwrap();
    }
    let (mut speeches, told) = speeches(&folder, 1000);
    speeches.order(say(1, "Yes.")).unwrap();
    assert_eq!(over(&told, 1), [(1, None)]);
    for name in FILES.iter().chain(&["F1.json"]) {
        std::fs::remove_file(folder.join(name)).unwrap();
    }
    speeches.order(say(2, "No.")).unwrap();
    assert_eq!(over(&told, 1), [(2, None)]);
    speeches.order(SayOrder::LetGo).unwrap();
    speeches.order(say(3, "Yes.")).unwrap();
    assert_eq!(over(&told, 1), [(3, Some(VoiceEnd::Broken))]);
    std::fs::remove_dir_all(&folder).unwrap();
}
