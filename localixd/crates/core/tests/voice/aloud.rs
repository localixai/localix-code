//! What the machine says aloud: the files brought and deleted at a client's word, and a text from the
//! word to say it to its last sound, one a connection.

use localixd_contracts::access::{ACCESS_REFUSED, Capability, Decision, DeviceGrant};
use localixd_contracts::ext::speech::VoiceSpeaker;
use localixd_contracts::ext::voice::{VoiceEnd, VoiceFault, VoiceSound};
use localixd_contracts::saying::{SayOrder, Spoke};
use localixd_core::voice::KEPT_MS;
use localixd_core::{
    Came, ConnId, Input, VoiceCall, VoiceEvent, VoiceFound, VoiceItem, VoicePiece, VoiceSpeechFound,
};
use serde_json::{Value, json};

use super::rig::{Rig, found, named};

fn with(here: bool) -> (Rig, ConnId) {
    let speech = Some(VoiceSpeechFound {
        size: 590,
        here,
        languages: vec!["ru".to_owned().try_into().unwrap()],
        model: None,
    });
    Rig::with(VoiceFound {
        speech,
        ..found(Some(VoicePiece::Here), &["en"])
    })
}

fn words(text: &str) -> Value {
    json!({ "text": text, "speaker": "female", "language": "ru" })
}

/// Says a text; what it is known by to the client and to what speaks.
fn say(rig: &mut Rig, conn: ConnId, text: &str) -> (String, u32) {
    rig.asked.clear();
    let said = rig.done(conn, "say", words(text)).unwrap();
    let Some(VoiceCall::Say(SayOrder::Say(asked))) = rig.asked.last() else {
        panic!("{:?}", rig.asked)
    };
    assert_eq!(
        (asked.words.as_str(), asked.speaker),
        (text, VoiceSpeaker::Female)
    );
    (said["voice"].as_str().unwrap().to_owned(), asked.voice)
}

fn sound(voice: u32) -> VoiceEvent {
    let samples = VoiceSound::from(vec![1, 0]);
    VoiceEvent::Spoke(Spoke::Sound { voice, samples })
}

#[test]
fn what_it_speaks_with_is_brought_told_as_it_comes_and_deleted() {
    let (mut rig, here) = with(false);
    let state = rig.done(here, "read", json!({})).unwrap();
    assert_eq!(
        state["speech"],
        json!({ "size": 590, "state": { "at": "absent" }, "languages": ["ru"] })
    );
    assert_eq!(rig.done(here, "say", words("hello")).unwrap_err().0, -32600);
    let state = rig.done(here, "speech", json!({ "on": true })).unwrap();
    assert_eq!(state["speech"]["state"]["at"], "coming");
    let [
        VoiceCall::Bring {
            job,
            item: VoiceItem::Speech,
        },
    ] = rig.asked[..]
    else {
        panic!("{:?}", rig.asked)
    };
    rig.asked.clear();
    rig.done(here, "speech", json!({ "on": true })).unwrap();
    assert_eq!(rig.asked, [], "it is on its way already");
    rig.shell(VoiceEvent::Brought { job });
    let (_, _, state) = rig.told.last().unwrap();
    assert_eq!(state["speech"]["state"], json!({ "at": "ready" }));
    let state = rig.done(here, "speech", json!({ "on": false })).unwrap();
    assert_eq!(state["speech"]["state"]["at"], "absent");
    let gone = [
        VoiceCall::Say(SayOrder::LetGo),
        VoiceCall::Drop(VoiceItem::Speech),
    ];
    assert_eq!(rig.asked, gone);
}

/// What could not be brought may have left something, and is no more on the list once it is not wanted.
#[test]
fn what_it_could_not_bring_is_deleted_when_it_is_switched_off() {
    let (mut rig, here) = with(false);
    rig.done(here, "speech", json!({ "on": true })).unwrap();
    let Some(VoiceCall::Bring { job, .. }) = rig.asked.pop() else {
        panic!("it is brought")
    };
    let why = VoiceFault::Space;
    rig.shell(VoiceEvent::NotBrought { job, why });
    rig.asked.clear();
    let state = rig.done(here, "speech", json!({ "on": false })).unwrap();
    assert_eq!(state["speech"]["state"], json!({ "at": "absent" }));
    assert_eq!(rig.asked, [VoiceCall::Drop(VoiceItem::Speech)]);
    // And once alone.
    rig.asked.clear();
    rig.done(here, "speech", json!({ "on": false })).unwrap();
    assert_eq!(rig.asked, []);
}

#[test]
fn a_daemon_that_cannot_speak_says_so_by_saying_nothing_of_it() {
    let (mut rig, here) = Rig::ready();
    let state = rig.done(here, "speech", json!({ "on": true })).unwrap();
    assert_eq!((state.get("speech"), &rig.asked[..]), (None, &[][..]));
}

#[test]
fn a_text_is_told_sound_by_sound_to_who_asked_and_then_that_it_is_over() {
    let (mut rig, here) = with(true);
    rig.client(2, DeviceGrant::owner());
    let (id, number) = say(&mut rig, here, "Готово.");
    rig.shell(sound(number));
    rig.shell(VoiceEvent::Spoke(Spoke::Over {
        voice: number,
        why: None,
    }));
    rig.shell(sound(number));
    let told = [
        (
            here,
            "spoke".to_owned(),
            json!({ "voice": id, "data": "AQA=" }),
        ),
        (
            here,
            "spoken".to_owned(),
            json!({ "voice": id, "why": null }),
        ),
    ];
    assert_eq!(rig.told, told, "and nothing after its end");
    let (_, number) = say(&mut rig, here, "again");
    let why = Some(VoiceEnd::Broken);
    rig.shell(VoiceEvent::Spoke(Spoke::Over { voice: number, why }));
    assert_eq!(rig.told.last().unwrap().2["why"], "broken");
    assert!(!rig.log.contains("Готово"), "S7");
}

#[test]
fn a_new_text_a_cancel_and_the_connections_end_each_silence_the_one_before() {
    let (mut rig, here) = with(true);
    let other = rig.client(2, DeviceGrant::owner());
    let (first, one) = say(&mut rig, here, "one");
    let (second, two) = say(&mut rig, here, "two");
    assert_eq!(rig.asked[0], VoiceCall::Say(SayOrder::Cancel(one)));
    rig.asked.clear();
    for (conn, id) in [(here, &first), (other, &second)] {
        rig.done(conn, "cancel", json!({ "voice": id })).unwrap();
    }
    assert_eq!(
        rig.asked,
        [],
        "that one is over, and another's is not theirs"
    );
    rig.done(here, "cancel", json!({ "voice": second }))
        .unwrap();
    assert_eq!(rig.asked, [VoiceCall::Say(SayOrder::Cancel(two))]);
    let (_, three) = say(&mut rig, here, "three");
    rig.asked.clear();
    rig.close(here);
    assert_eq!(rig.asked, [VoiceCall::Say(SayOrder::Cancel(three))]);
    assert_eq!(rig.told, [], "nobody is told of what they ended");
}

#[test]
fn a_text_is_said_to_who_may_write_to_an_agent_alone() {
    let (mut rig, _) = with(true);
    let deny = |decisions: localixd_contracts::access::Decisions| {
        decisions.with(Capability::SessionsPrompt, Decision::Deny)
    };
    let grant = Rig::grant(named("tok-guest"), deny);
    let guest = rig.comes(3, grant, Came::Here);
    assert_eq!(
        rig.done(guest, "say", words("x")).unwrap_err().0,
        ACCESS_REFUSED
    );
}

/// The page waits for the end of what it asked for: one that is taken away is told, as a voice is.
#[test]
fn who_may_write_to_no_agent_any_more_is_told_that_their_text_is_over() {
    let (mut rig, _) = with(true);
    let grant = Rig::grant(named("tok-guest"), |all| all);
    let guest = rig.comes(3, grant, Came::Here);
    let (text, number) = say(&mut rig, guest, "one");
    rig.asked.clear();
    rig.told.clear();
    let denied = Rig::grant(named("tok-guest"), |all| {
        all.with(Capability::SessionsPrompt, Decision::Deny)
    });
    rig.feed(Input::Grants(vec![DeviceGrant::owner(), denied]));
    assert_eq!(rig.asked, [VoiceCall::Say(SayOrder::Cancel(number))]);
    let over = json!({ "voice": text, "why": "broken" });
    let told = rig.told.iter().find(|(_, what, _)| what == "spoken");
    assert_eq!(told, Some(&(guest, "spoken".to_owned(), over)));
}

/// The nets of a voice take a moment to read and hundreds of megabytes to keep: the next text finds them, a silent machine does
/// not hold them.
#[test]
fn what_speaks_is_kept_a_minute_after_the_last_text() {
    let let_go = VoiceCall::Say(SayOrder::LetGo);
    let (mut rig, here) = with(true);
    let (_, one) = say(&mut rig, here, "one");
    rig.pass(KEPT_MS);
    assert!(!rig.asked.contains(&let_go), "it is said still");
    let over = |voice| VoiceEvent::Spoke(Spoke::Over { voice, why: None });
    rig.shell(over(one));
    rig.pass(KEPT_MS - 1);
    // Another within the minute, and one in its place: the minute begins anew after the last.
    say(&mut rig, here, "two");
    let (id, _) = say(&mut rig, here, "three");
    rig.pass(KEPT_MS);
    assert!(!rig.asked.contains(&let_go));
    rig.done(here, "cancel", json!({ "voice": id })).unwrap();
    rig.pass(KEPT_MS);
    assert!(rig.asked.contains(&let_go));
    assert_eq!(
        rig.core.next_due(),
        None,
        "nothing is left to wait for (E5)"
    );
}

/// Its files are deleted after what is said with them has ended, and nothing of them stays in memory.
#[test]
fn a_text_ends_as_what_speaks_is_switched_off() {
    let (mut rig, here) = with(true);
    let (id, number) = say(&mut rig, here, "one");
    rig.asked.clear();
    rig.told.clear();
    rig.done(here, "speech", json!({ "on": false })).unwrap();
    let asked = [
        VoiceCall::Say(SayOrder::Cancel(number)),
        VoiceCall::Say(SayOrder::LetGo),
        VoiceCall::Drop(VoiceItem::Speech),
    ];
    assert_eq!(rig.asked, asked);
    let over = json!({ "voice": id, "why": "broken" });
    let told = rig.told.iter().find(|(_, what, _)| what == "spoken");
    assert_eq!(told, Some(&(here, "spoken".to_owned(), over)));
    assert_eq!(rig.core.next_due(), None);
}
