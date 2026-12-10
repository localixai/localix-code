//! The setting localixd keeps for the app, as the app holds it: read from the daemon's key in
//! the words the Settings page uses, the default where it holds none or a word this app does
//! not know, another client's change taking its place, the default before the daemon answers,
//! and the page's change held to the choices before it goes.

use std::time::Duration;

use serde_json::{Value, json};

use super::{DaemonSettings, Kept, NOTICE_KEY, Prefs, asked};
use crate::browser::settings::CommandNotice;

fn prefs(pairs: &[(&str, Value)]) -> Prefs {
    (pairs.iter())
        .map(|(key, value)| ((*key).to_owned(), value.clone()))
        .collect()
}

#[test]
fn the_key_is_the_desktops_own() {
    assert_eq!(NOTICE_KEY, "desktop.command-notice");
}

#[test]
fn each_value_is_read_in_the_words_settings_uses() {
    let kept = Kept::of(&prefs(&[(NOTICE_KEY, json!("5m"))]));
    assert_eq!(kept.command_notice, CommandNotice::After5m);
    assert_eq!(kept.command_notice.after(), Some(Duration::from_secs(300)));
}

#[test]
fn a_value_missing_or_not_known_is_the_default() {
    let none = Kept::of(&Prefs::new());
    assert_eq!(none.command_notice, CommandNotice::After30s);
    let strange = Kept::of(&prefs(&[
        (NOTICE_KEY, json!(30)),
        ("desktop.resume-agents", json!("off")),
        ("desktop.theme", json!("dark")),
    ]));
    assert_eq!(strange, none);
}

#[test]
fn the_page_shows_what_localixd_keeps_and_each_rows_default() {
    let held = DaemonSettings::default();
    held.told(&prefs(&[(NOTICE_KEY, json!("off"))]));
    let mut page = json!({ "settings": { "theme": "dark" }, "defaults": { "theme": "dark" } });
    held.now().shown_in(&mut page);
    assert_eq!(page["settings"]["command_notice"], "off");
    assert_eq!(page["defaults"]["command_notice"], "30s");
    assert!(page["settings"].get("resume_agents").is_none());
    assert_eq!(
        page["settings"]["theme"], "dark",
        "the rest is left as it was"
    );
}

#[test]
fn another_clients_change_takes_the_place_of_what_was_held() {
    let held = DaemonSettings::default();
    held.told(&prefs(&[(NOTICE_KEY, json!("1m"))]));
    held.told(&prefs(&[(NOTICE_KEY, json!("off"))]));
    assert_eq!(held.now().command_notice, CommandNotice::Off);
}

#[test]
fn before_localixd_answers_nothing_is_known_and_the_rest_is_the_default() {
    let held = DaemonSettings::default();
    assert_eq!(held.known(), None);
    assert_eq!(held.now(), Kept::default());
    held.unreached();
    assert_eq!(held.known(), None);
}

#[test]
fn settings_read_once_stay_when_localixd_is_lost_after() {
    let held = DaemonSettings::default();
    held.told(&prefs(&[(NOTICE_KEY, json!("off"))]));
    held.unreached();
    assert_eq!(held.now().command_notice, CommandNotice::Off);
}

#[test]
fn a_change_on_the_page_goes_as_localixds_key_and_a_wrong_one_is_refused() {
    assert_eq!(
        asked(&json!({ "command_notice": "1m" })),
        Ok(vec![(NOTICE_KEY, json!("1m"))])
    );
    assert_eq!(asked(&json!({ "theme": "dark" })), Ok(vec![]));
    assert_eq!(asked(&json!({ "resume_agents": "off" })), Ok(vec![]));
    assert!(asked(&json!({ "command_notice": "7s" })).is_err());
    assert!(asked(&json!({ "command_notice": 30 })).is_err());
}
