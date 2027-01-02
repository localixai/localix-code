//! A voice heard: its start, its sound, its words and its final ones, and the models kept a while
//! after.

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ext::voice::{LanguageCode, VoiceSource};
use localixd_contracts::hearing::{Order, Said};
use localixd_contracts::wire::Share;
use localixd_core::voice::{KEPT_MS, VOICES};
use localixd_core::{ConnId, VoiceCall};
use serde_json::json;

use super::rig::{Rig, number};

/// A voice begun, and its number; what was asked before is forgotten.
fn speaking() -> (Rig, ConnId, String, u32) {
    let (mut rig, here) = Rig::ready();
    let voice = rig.begin(here);
    let number = number(&rig.ordered());
    (rig, here, voice, number)
}

#[test]
fn a_start_names_the_languages_with_their_files_and_the_phrases() {
    let (mut rig, here) = Rig::ready();
    rig.done(here, "languages", json!({ "languages": ["en", "es"] }))
        .unwrap();
    let asked = json!({ "source": "client", "phrases": ["localixd"] });
    rig.done(here, "start", asked).unwrap();
    let ordered = rig.ordered();
    let [Order::Start(asked)] = &ordered[..] else {
        panic!("{ordered:?}")
    };
    let languages: Vec<_> = (asked.languages.iter())
        .map(|spoken| (spoken.code.as_str(), spoken.file.as_str(), spoken.ends))
        .collect();
    let told = [("en", "en-es.tzf", None), ("es", "en-es.tzf", Some(85))];
    assert_eq!(
        languages, told,
        "whether they have finished is asked in what was measured"
    );
    assert_eq!(asked.phrases[0].as_str(), "localixd");
    assert_eq!(asked.source, VoiceSource::Client);
}

#[test]
fn only_a_voices_own_whole_sound_is_given_on() {
    let (mut rig, here, voice, number) = speaking();
    let other = rig.client(2, DeviceGrant::owner());
    rig.audio(here, &voice, "AQIDBA==");
    let sound = Order::Sound {
        voice: number,
        samples: vec![1, 2, 3, 4].into(),
    };
    assert_eq!(rig.ordered(), [sound]);
    // Another's sound, half a sample, a voice there is not: passed by.
    rig.audio(other, &voice, "AQIDBA==");
    rig.audio(here, &voice, "AQID");
    rig.audio(here, "v-0", "AQIDBA==");
    rig.nothing_asked();
    rig.ask(here, "finish", json!({ "voice": voice }));
    rig.asked.clear();
    rig.audio(here, &voice, "AQIDBA==");
    rig.nothing_asked();
}

#[test]
fn a_voice_is_heard_word_by_word_and_finished() {
    let (mut rig, here, voice, number) = speaking();
    rig.says(Said::Heard {
        voice: number,
        settled: "open the".to_owned(),
        open: " door".to_owned(),
        level: Share::capped(0.25),
        language: Some(LanguageCode::try_from("en".to_owned()).unwrap()),
        done: Some(Share::capped(0.75)),
    });
    let heard = json!({ "voice": voice, "settled": "open the", "open": " door", "level": 0.25,
                        "language": "en", "done": 0.75 });
    assert_eq!(rig.told.pop(), Some((here, "heard".to_owned(), heard)));
    let finish = rig.ask(here, "finish", json!({ "voice": voice }));
    assert_eq!(rig.answers.get(&finish), None, "it waits for the words");
    assert_eq!(rig.ordered(), [Order::Finish(number)]);
    rig.finished(number, "Open the door.");
    let done = rig.answers.remove(&finish).unwrap();
    assert_eq!(
        done,
        Ok(json!({ "text": "Open the door.", "language": "en" }))
    );
    // A finished voice has not ended by itself, and what is said of it after is nobody's.
    rig.heard(number, "open the door");
    rig.nothing_told();
    let again = rig.done(here, "finish", json!({ "voice": voice }));
    assert_eq!(again.unwrap_err().0, -32600);
    assert!(!rig.log.contains("door"), "S7: {}", rig.log);
}

#[test]
fn the_models_are_kept_a_minute_after_the_last_voice() {
    let let_go = VoiceCall::Hear(Order::LetGo);
    let (mut rig, here) = Rig::ready();
    let voice = rig.begin(here);
    rig.done(here, "cancel", json!({ "voice": voice })).unwrap();
    rig.pass(KEPT_MS - 1);
    assert!(!rig.asked.contains(&let_go));
    // Another voice within the minute finds them, and the minute begins anew after it.
    let voice = rig.begin(here);
    rig.pass(KEPT_MS);
    assert!(!rig.asked.contains(&let_go), "somebody speaks");
    rig.done(here, "cancel", json!({ "voice": voice })).unwrap();
    rig.pass(KEPT_MS);
    assert!(rig.asked.contains(&let_go));
    assert_eq!(
        rig.core.next_due(),
        None,
        "nothing is left to wait for (E5)"
    );
}

#[test]
fn two_voices_at_once_are_told_apart_and_four_are_the_most() {
    let (mut rig, here) = Rig::ready();
    let other = rig.client(2, DeviceGrant::owner());
    rig.begin(here);
    let one = number(&rig.ordered());
    rig.begin(other);
    let two = number(&rig.ordered());
    rig.heard(two, "two");
    rig.heard(one, "one");
    let told: Vec<_> = (rig.told.iter())
        .map(|(to, _, said)| (*to, said["settled"].as_str().unwrap()))
        .collect();
    assert_eq!(told, [(other, "two"), (here, "one")]);
    let twice = rig.done(here, "start", json!({ "source": "client" }));
    assert_eq!(twice.unwrap_err().0, -32600, "one a connection");
    for conn in 3..=4 {
        let conn = rig.client(conn, DeviceGrant::owner());
        rig.begin(conn);
    }
    let fifth = rig.client(5, DeviceGrant::owner());
    let refused = rig.done(fifth, "start", json!({ "source": "client" }));
    assert_eq!(refused.unwrap_err().0, -32600, "{VOICES} a machine");
}
