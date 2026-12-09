//! The app's settings that localixd keeps, from a stand-in `serve` that keeps them as localixd
//! does to what the window holds: read as the app reaches it, the defaults where it keeps none,
//! another client's change taken and drawn, the person's change set there and its refusal
//! drawn, and nothing known when localixd cannot be reached.

use std::collections::BTreeMap;
use std::sync::mpsc::{Receiver, RecvTimeoutError, sync_channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};

use super::{Shown, heard, set};
use crate::browser::DaemonSettings;
use crate::terminal::daemon::fake::{Fake, keeping, notify};
use crate::terminal::daemon::{Client, Starter};

const RESUME: &str = "desktop.resume-agents";

fn never() -> Starter {
    Arc::new(|| Err("no localixd to start".into()))
}

/// A holder of the app's own, as the app has one, and what Settings was drawn with each time.
fn held() -> (&'static DaemonSettings, Shown, Receiver<Option<String>>) {
    let held: &'static DaemonSettings = Box::leak(Box::default());
    let (to, drawn) = sync_channel(16);
    let to = Mutex::new(to);
    let shown: Shown = Arc::new(move |error: Option<&str>| {
        let _ = to.lock().unwrap().send(error.map(str::to_owned));
    });
    (held, shown, drawn)
}

fn kept(pairs: &[(&str, Value)]) -> Arc<Mutex<BTreeMap<String, Value>>> {
    let pairs = (pairs.iter()).map(|(key, value)| ((*key).to_owned(), value.clone()));
    Arc::new(Mutex::new(pairs.collect()))
}

/// What Settings was drawn with next: its error, if any; or no drawing within two seconds.
fn drawn(drawn: &Receiver<Option<String>>) -> Result<Option<String>, RecvTimeoutError> {
    drawn.recv_timeout(Duration::from_secs(2))
}

#[test]
fn the_settings_are_read_from_localixd_as_the_app_reaches_it() {
    let fake = Fake::new(keeping(&kept(&[(RESUME, json!("off"))])));
    let (held, shown, painted) = held();
    heard(&Client::new(fake.socket, never()), held, &shown);
    assert_eq!(held.resumes(Duration::ZERO), Some(false));
    assert_eq!(drawn(&painted), Ok(None), "Settings drawn as read");
}

#[test]
fn where_localixd_keeps_none_they_are_the_defaults() {
    let fake = Fake::new(keeping(&kept(&[("chat.enter-sends", json!(true))])));
    let (held, shown, _painted) = held();
    heard(&Client::new(fake.socket, never()), held, &shown);
    assert_eq!(held.resumes(Duration::ZERO), Some(true));
}

#[test]
fn another_clients_change_is_held_and_settings_drawn_with_it() {
    let fake = Fake::new(keeping(&kept(&[])));
    let (held, shown, painted) = held();
    // Kept while it is heard, as the app's one client is.
    let client = Client::new(fake.socket.clone(), never());
    heard(&client, held, &shown);
    assert_eq!(drawn(&painted), Ok(None));
    fake.push(&notify(
        "_ai.localix/prefs/changed",
        json!({ "prefs": { RESUME: "off" } }),
    ));
    assert_eq!(drawn(&painted), Ok(None), "drawn again");
    assert_eq!(held.resumes(Duration::ZERO), Some(false));
}

#[test]
fn the_persons_change_is_set_in_localixd_and_held_from_its_answer() {
    let fake = Fake::new(keeping(&kept(&[])));
    let client = Client::new(fake.socket.clone(), never());
    let (held, shown, painted) = held();
    set(Some(&client), held, RESUME, &json!("off"), &shown);
    let sent = fake.sent("_ai.localix/prefs/set", 1);
    assert_eq!(sent[0]["params"], json!({ "key": RESUME, "value": "off" }));
    assert_eq!(held.resumes(Duration::ZERO), Some(false));
    assert_eq!(drawn(&painted), Ok(None));
}

#[test]
fn a_change_localixd_refuses_is_drawn_with_its_words_and_nothing_held_changes() {
    let fake = Fake::new(keeping(&kept(&[(RESUME, json!("off"))])));
    let client = Client::new(fake.socket, never());
    let (held, shown, painted) = held();
    heard(&client, held, &shown);
    assert_eq!(drawn(&painted), Ok(None));
    set(Some(&client), held, "desktop.full", &json!("on"), &shown);
    assert_eq!(
        drawn(&painted),
        Ok(Some("localixd keeps at most 256 settings".into()))
    );
    assert_eq!(held.resumes(Duration::ZERO), Some(false));
    set(None, held, RESUME, &json!("on"), &shown);
    assert!(
        drawn(&painted).is_ok_and(|error| error.is_some()),
        "no localixd here"
    );
}

#[test]
fn with_localixd_not_reached_resuming_is_not_known() {
    let fake = Fake::new(keeping(&kept(&[])));
    fake.stop();
    let (held, shown, _painted) = held();
    heard(&Client::new(fake.socket, never()), held, &shown);
    assert_eq!(held.resumes(Duration::from_secs(5)), None);
}
