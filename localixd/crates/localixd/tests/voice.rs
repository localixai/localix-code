//! Speaking through the shell (`docs/protocol.md`, "`_ai.localix/voice/*`"): the real core,
//! adapters and keeper of the files, a pack from a server of the test's, and a fake behind the port
//! a voice is heard by (`voice/fake.rs`). A pack is brought, heard and finished; a download is
//! damaged, or let go halfway; a voice falls or stands still; a connection is lost mid-voice. How
//! long the models are kept is the core's test (`crates/core/tests/voice/spoken.rs`), whose clock is
//! the test's; what hears is `localixd-voice`'s, and the whole daemon with it `heard.rs`'s.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "test code: a broken fixture is the test's failure"
)]

#[path = "voice/fake.rs"]
mod fake;
#[path = "voice/rig.rs"]
mod rig;
#[path = "voice/server.rs"]
mod server;
#[path = "work_sync/wire.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod wire;

use std::time::Duration;

use rig::{Rig, sound};
use serde_json::{Value, json};
use wire::Client;

/// Far longer than any answer takes: a failure is a missing answer, never a slow machine.
const WITHIN: Duration = Duration::from_secs(30);
const CHANGED: &str = "_ai.localix/voice/changed";
const HEARD: &str = "_ai.localix/voice/heard";
const ENDED: &str = "_ai.localix/voice/ended";

async fn ask(client: &mut Client, what: &str, params: Value) -> Value {
    let method = format!("_ai.localix/voice/{what}");
    client.result(&method, &params).await
}

/// Waits until where speaking stands, as `client` is told it, is what `wanted` takes.
async fn until(client: &mut Client, wanted: impl Fn(&Value) -> bool) -> Value {
    loop {
        let state = client.told(CHANGED).await;
        if wanted(&state) {
            return state;
        }
    }
}

fn pack(state: &Value) -> &Value {
    &state["packs"][0]["state"]
}

/// Brings the one pack and waits until all of it is ready.
async fn bring(client: &mut Client) -> Value {
    let add = json!({ "pack": "en-ru", "languages": ["en"] });
    ask(client, "add", add).await;
    let ready = json!({ "at": "ready" });
    until(client, |state| {
        *pack(state) == ready && state["engine"] == ready && state["languages"] == json!(["en"])
    })
    .await
}

async fn begin(client: &mut Client, phrases: &[&str]) -> Value {
    let start = json!({ "source": "client", "phrases": phrases });
    ask(client, "start", start).await["voice"].clone()
}

async fn speak(client: &mut Client, voice: &Value, samples: usize) {
    let audio = json!({ "voice": voice, "data": sound(samples) });
    client.note("_ai.localix/voice/audio", &audio).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_pack_is_brought_and_a_voice_heard_word_by_word() {
    let mut rig = Rig::start().await;
    let mut me = rig.client().await;
    let state = ask(&mut me, "read", json!({})).await;
    let away = json!({ "at": "absent" });
    assert_eq!((&state["engine"], pack(&state)), (&away, &away));
    bring(&mut me).await;
    rig.holds(&["en-ru.tzf", "kept.json", "shared.bin"]).await;
    #[cfg(unix)]
    assert_eq!(rig.mode(), 0o700, "S4");
    assert_eq!(rig.file("en-ru.tzf"), server::PACK, "kept unpacked");

    let voice = begin(&mut me, &["pelican", "heron"]).await;
    speak(&mut me, &voice, 1600).await;
    speak(&mut me, &voice, 1600).await;
    for came in ["1600", "3200"] {
        let heard = me.told(HEARD).await;
        let wanted = json!({ "voice": voice, "settled": "pelican heron", "open": came,
                             "level": 0.5, "language": "en" });
        assert_eq!(heard, wanted);
    }
    let finished = ask(&mut me, "finish", json!({ "voice": voice })).await;
    assert_eq!(
        finished,
        json!({ "text": "pelican heron 3200", "language": "en" })
    );
    // This machine has no microphone, as the fake said.
    let state = ask(&mut me, "read", json!({})).await;
    assert_eq!(state["microphone"], false);

    // A daemon started again finds all of it here, and what was chosen.
    rig.restart().await;
    let mut me = rig.client().await;
    let state = ask(&mut me, "read", json!({})).await;
    let ready = json!({ "at": "ready" });
    assert_eq!((&state["engine"], pack(&state)), (&ready, &ready));
    assert_eq!(state["languages"], json!(["en"]));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn two_speak_at_once_and_one_that_leaves_takes_only_its_own_voice() {
    let rig = Rig::start().await;
    let (mut one, mut two) = (rig.client().await, rig.client().await);
    bring(&mut one).await;
    let first = begin(&mut one, &["pelican"]).await;
    let second = begin(&mut two, &["heron"]).await;
    speak(&mut one, &first, 100).await;
    speak(&mut two, &second, 200).await;
    assert_eq!(one.told(HEARD).await["settled"], "pelican");
    assert_eq!(two.told(HEARD).await["settled"], "heron");
    drop(one);
    speak(&mut two, &second, 200).await;
    assert_eq!(two.told(HEARD).await["open"], "400");
    let finished = ask(&mut two, "finish", json!({ "voice": second })).await;
    assert_eq!(finished["text"], "heron 400");
    let voice = begin(&mut two, &[]).await;
    ask(&mut two, "cancel", json!({ "voice": voice })).await;
    begin(&mut two, &[]).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_voice_that_falls_or_stands_still_is_told_and_the_next_is_heard() {
    let rig = Rig::start().await;
    let mut me = rig.client().await;
    bring(&mut me).await;
    for (word, why) in [("falls", "no-microphone"), ("still", "broken")] {
        let voice = begin(&mut me, &[word]).await;
        speak(&mut me, &voice, 100).await;
        let ended = me.told(ENDED).await;
        assert_eq!(ended, json!({ "voice": voice, "why": why }), "{word}");
    }
    let voice = begin(&mut me, &["heron"]).await;
    speak(&mut me, &voice, 100).await;
    assert_eq!(me.told(HEARD).await["voice"], voice);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_damaged_download_leaves_nothing_and_may_be_asked_again() {
    let rig = Rig::start().await;
    let mut me = rig.client().await;
    rig.server.damage(true);
    let add = json!({ "pack": "en-ru", "languages": ["ru"] });
    ask(&mut me, "add", add).await;
    let failed = json!({ "at": "failed", "why": "damaged" });
    let state = until(&mut me, |state| *pack(state) == failed).await;
    assert_eq!(state["languages"], json!([]));
    assert!(!rig.files().contains(&"en-ru.tzf".to_owned()));
    rig.server.damage(false);
    bring(&mut me).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_pack_removed_while_it_comes_never_appears() {
    let rig = Rig::start().await;
    let mut me = rig.client().await;
    rig.server.hold(true);
    let add = json!({ "pack": "en-ru", "languages": ["ru"] });
    ask(&mut me, "add", add).await;
    let coming = |state: &Value| pack(state)["got"].as_u64().is_some_and(|got| got > 0);
    until(&mut me, coming).await;
    let state = ask(&mut me, "remove", json!({ "pack": "en-ru" })).await;
    let away = json!({ "at": "absent" });
    assert_eq!(pack(&state), &away);
    rig.server.hold(false);
    rig.nothing_coming().await;
    assert!(!rig.files().contains(&"en-ru.tzf".to_owned()));
    let state = bring(&mut me).await;
    assert_eq!(
        state["languages"],
        json!(["en"]),
        "what was let go chose nothing"
    );
    ask(&mut me, "remove", json!({ "pack": "en-ru" })).await;
    let state = ask(&mut me, "read", json!({})).await;
    assert_eq!((pack(&state), &state["languages"]), (&away, &json!([])));
    rig.gone("en-ru.tzf").await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn what_speaks_is_brought_whole_says_a_text_and_is_deleted() {
    let mut rig = Rig::start().await;
    let mut me = rig.client().await;
    let state = ask(&mut me, "speech", json!({ "on": true })).await;
    assert_eq!(state["speech"]["state"]["at"], "coming");
    let ready = json!({ "at": "ready" });
    until(&mut me, |state| state["speech"]["state"] == ready).await;
    rig.holds(&["kept.json", "one.onnx", "two.json"]).await;

    let words = |text: &str| json!({ "text": text, "speaker": "male", "language": "en" });
    let voice = ask(&mut me, "say", words("ab")).await["voice"].clone();
    let sound = me.told("_ai.localix/voice/spoke").await;
    assert_eq!(sound, json!({ "voice": voice, "data": "YWI=" }));
    let over = me.told("_ai.localix/voice/spoken").await;
    assert_eq!(over, json!({ "voice": voice, "why": null }));
    ask(&mut me, "say", words("mute")).await;
    assert_eq!(me.told("_ai.localix/voice/spoken").await["why"], "broken");

    // It is still here after a restart, and gone once it is not wanted.
    rig.restart().await;
    let mut me = rig.client().await;
    let state = ask(&mut me, "read", json!({})).await;
    assert_eq!(state["speech"]["state"], ready);
    ask(&mut me, "speech", json!({ "on": false })).await;
    rig.holds(&["kept.json"]).await;
}

/// The first word is waited for, and what hears it is a tenth of what speaks: the line is its own till it is here.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn what_hears_is_brought_before_what_speaks() {
    let rig = Rig::start().await;
    let mut me = rig.client().await;
    rig.server.hold(true);
    let add = json!({ "pack": "en-ru", "languages": ["ru"] });
    ask(&mut me, "add", add).await;
    let state = ask(&mut me, "speech", json!({ "on": true })).await;
    assert_eq!(state["speech"]["state"]["at"], "coming", "it is on its way");
    let coming = |state: &Value| pack(state)["got"].as_u64().is_some_and(|got| got > 0);
    until(&mut me, coming).await;
    let speech = "/one.onnx.gz".to_owned();
    assert!(!rig.server.asked().contains(&speech));
    rig.server.hold(false);
    let ready = json!({ "at": "ready" });
    until(&mut me, |state| state["speech"]["state"] == ready).await;
    assert!(rig.server.asked().contains(&speech));

    // One that is let go while it waits is not brought after all.
    ask(&mut me, "remove", json!({ "pack": "en-ru" })).await;
    ask(&mut me, "speech", json!({ "on": false })).await;
    let before = rig.server.asked().len();
    rig.server.hold(true);
    ask(
        &mut me,
        "add",
        json!({ "pack": "en-ru", "languages": ["ru"] }),
    )
    .await;
    ask(&mut me, "speech", json!({ "on": true })).await;
    ask(&mut me, "speech", json!({ "on": false })).await;
    rig.server.hold(false);
    until(&mut me, |state| *pack(state) == ready).await;
    rig.nothing_coming().await;
    assert!(!rig.server.asked()[before..].contains(&speech));
}

/// A file that is cut short, changed or gone is not spoken with: it is brought again, it alone, at the next word for it.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn what_speaks_and_is_not_as_it_was_installed_is_brought_again_when_asked() {
    let mut rig = Rig::start().await;
    let mut me = rig.client().await;
    let speech = |on: bool| json!({ "on": on });
    let ready = json!({ "at": "ready" });
    ask(&mut me, "speech", speech(true)).await;
    until(&mut me, |state| state["speech"]["state"] == ready).await;
    let mut other = server::PACK.to_vec();
    other[7] ^= 1;
    for old in [false, true] {
        if old {
            // As one before it kept it, with no word of what was installed.
            rig.holds(&["kept.json", "one.onnx", "two.json"]).await;
            let mut kept: Value = serde_json::from_slice(&rig.file("kept.json")).unwrap();
            kept.as_object_mut().unwrap().remove("made").unwrap();
            rig.spoil("kept.json", Some(kept.to_string().as_bytes()));
            rig.restart().await;
            me = rig.client().await;
            let state = ask(&mut me, "read", json!({})).await;
            assert_eq!(state["speech"]["state"], ready);
            assert_eq!(rig.read("one.onnx").await.unwrap(), server::PACK);
        }
        for spoilt in [Some(&b""[..]), Some(&server::PACK[..9]), Some(&other), None] {
            rig.spoil("one.onnx", spoilt);
            // Where it is not known what it was, it is read, and is no net.
            let unknown = spoilt.filter(|all| old && all.is_empty());
            assert_eq!(rig.read("one.onnx").await.as_deref(), unknown);
            if unknown.is_some() {
                rig.damaged("one.onnx").await;
            }
            let failed = json!({ "at": "failed", "why": "damaged" });
            until(&mut me, |state| state["speech"]["state"] == failed).await;
            assert!(!rig.files().contains(&"one.onnx".to_owned()));
            let before = rig.server.asked().len();
            ask(&mut me, "speech", speech(true)).await;
            until(&mut me, |state| state["speech"]["state"] == ready).await;
            assert_eq!(rig.server.asked()[before..], ["/one.onnx.gz"]);
            assert_eq!(rig.read("one.onnx").await.unwrap(), server::PACK);
        }
    }
}

/// The languages that were on are on once the pack is here again, and a file that is as it was is left alone, whatever was said of it.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_pack_that_is_not_as_it_was_installed_is_brought_again_with_its_languages() {
    let rig = Rig::start().await;
    let mut me = rig.client().await;
    bring(&mut me).await;
    rig.damaged("shared.bin").await;
    rig.spoil("en-ru.tzf", Some(b"no pack"));
    assert_eq!(rig.read("en-ru.tzf").await, None);
    let failed = json!({ "at": "failed", "why": "damaged" });
    let state = until(&mut me, |state| *pack(state) == failed).await;
    assert_eq!(state["engine"], json!({ "at": "ready" }));
    assert_eq!(state["languages"], json!([]));
    let again = json!({ "pack": "en-ru", "languages": ["ru"] });
    ask(&mut me, "add", again.clone()).await;
    let on = json!(["en", "ru"]);
    until(&mut me, |state| state["languages"] == on).await;
    assert_eq!(rig.read("en-ru.tzf").await.unwrap(), server::PACK);

    // What every pack needs comes at a word for any of them.
    rig.spoil("shared.bin", None);
    assert_eq!(rig.read("shared.bin").await, None);
    until(&mut me, |state| state["engine"] == failed).await;
    ask(&mut me, "add", again).await;
    until(&mut me, |state| state["languages"] == on).await;
    assert!(rig.read("shared.bin").await.is_some());
}
