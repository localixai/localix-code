//! The person's settings against a stand-in `serve` that keeps them as localixd does: the whole
//! map read, one key set and every setting answered, a refusal in the daemon's words, another
//! client's change heard, and the map read again once a restarted daemon is reached.

use std::collections::BTreeMap;
use std::sync::mpsc::{Receiver, sync_channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};

use super::super::fake::{Fake, keeping, notify};
use super::super::wire::{PREFS_CHANGED, PREFS_GET, PREFS_SET};
use super::{Prefs, PrefsHearer};
use crate::terminal::daemon::{Client, Starter};

fn never() -> Starter {
    Arc::new(|| Err("no localixd to start".into()))
}

fn prefs(pairs: &[(&str, Value)]) -> Prefs {
    (pairs.iter())
        .map(|(key, value)| ((*key).to_owned(), value.clone()))
        .collect()
}

/// A hearer that hands on what it heard.
fn hearer() -> (PrefsHearer, Receiver<Prefs>) {
    let (to, heard) = sync_channel(16);
    let to = Mutex::new(to);
    let hearer: PrefsHearer = Arc::new(move |prefs: &Prefs| {
        let _ = to.lock().unwrap().send(prefs.clone());
    });
    (hearer, heard)
}

fn next(heard: &Receiver<Prefs>) -> Option<Prefs> {
    heard.recv_timeout(Duration::from_secs(2)).ok()
}

#[test]
fn every_setting_is_read_and_another_clients_change_is_heard() {
    let kept = Arc::new(Mutex::new(prefs(&[(
        "desktop.command-notice",
        json!("off"),
    )])));
    let fake = Fake::new(keeping(&kept));
    let client = Client::new(fake.socket.clone(), never());
    let (hearer, heard) = hearer();
    let read = client.hear_prefs(hearer);
    assert_eq!(read, Ok(prefs(&[("desktop.command-notice", json!("off"))])));
    let changed = prefs(&[("desktop.command-notice", json!("5m"))]);
    fake.push(&notify(PREFS_CHANGED, json!({ "prefs": changed })));
    assert_eq!(next(&heard), Some(changed));
}

#[test]
fn a_key_is_set_with_its_value_and_every_setting_comes_back() {
    let kept = Arc::new(Mutex::new(prefs(&[("chat.enter-sends", json!(true))])));
    let fake = Fake::new(keeping(&kept));
    let client = Client::new(fake.socket.clone(), never());
    let after = client.set_pref("desktop.command-notice", json!("off"));
    let both = prefs(&[
        ("chat.enter-sends", json!(true)),
        ("desktop.command-notice", json!("off")),
    ]);
    assert_eq!(after, Ok(both));
    let sent = fake.sent(PREFS_SET, 1);
    assert_eq!(
        sent[0]["params"],
        json!({ "key": "desktop.command-notice", "value": "off" })
    );
}

#[test]
fn a_set_the_daemon_refuses_says_its_words() {
    let kept = Arc::new(Mutex::new(BTreeMap::new()));
    let fake = Fake::new(keeping(&kept));
    let client = Client::new(fake.socket, never());
    assert_eq!(
        client.set_pref("desktop.full", json!(1)),
        Err("localixd keeps at most 256 settings".into())
    );
}

#[test]
fn a_daemon_that_keeps_no_settings_is_said_to_be_too_old() {
    let fake = Fake::new(Arc::new(|message: &Value| {
        vec![json!({ "jsonrpc": "2.0", "id": message["id"],
            "error": { "code": -32601, "message": "no such method" } })]
    }));
    let client = Client::new(fake.socket, never());
    let refused = client.set_pref("desktop.command-notice", json!("off"));
    assert!(refused.is_err_and(|why| why.contains("update localixd")));
}

#[test]
fn after_the_daemon_restarts_every_setting_is_read_again() {
    let kept = Arc::new(Mutex::new(prefs(&[(
        "desktop.command-notice",
        json!("30s"),
    )])));
    let fake = Arc::new(Fake::new(keeping(&kept)));
    // The starter is the daemon started again, its settings changed while it was away.
    let (again, kept_again) = (Arc::clone(&fake), Arc::clone(&kept));
    let start: Starter = Arc::new(move || {
        *kept_again.lock().unwrap() = prefs(&[("desktop.command-notice", json!("off"))]);
        again.listen(keeping(&kept_again));
        Ok(())
    });
    let client = Client::new(fake.socket.clone(), start);
    let (hearer, heard) = hearer();
    assert!(client.hear_prefs(hearer).is_ok());
    fake.stop();
    assert_eq!(
        next(&heard),
        Some(prefs(&[("desktop.command-notice", json!("off"))]))
    );
    assert_eq!(fake.sent(PREFS_GET, 2).len(), 2);
}
