//! The person signs Claude Code in with another account (owner's report, 2026-12-09): the first
//! account's plan has a 5-hour and a weekly window, the second's a weekly one alone. Claude Code's
//! adapter sends every window the account has inside `unifiedWindows` (as recorded from a real
//! session: `{five_hour, seven_day, seven_day_overage_included}` on one account, `{seven_day}`
//! alone on another), so a word that no longer names a window says that window is gone.
//!
//! The board takes a whole `each` word as the harness's whole figure: a window the new word
//! leaves out is dropped, not kept beside the new ones, stale, for ever.

use std::collections::BTreeMap;

use localixd_core::usage::{Limits, Named, Resets, ResetsIn, UsedOf, WindowAt};
use serde_json::{Value, json};

use crate::rig::{Rig, WALL_MS, id};

fn path(keys: &[&str]) -> Vec<String> {
    keys.iter().map(|key| (*key).to_owned()).collect()
}

/// `alpha` with Claude Code's own `limits` (`crates/registry/data/adapters.json`).
fn claude() -> Limits {
    let named = |id: &str, label: &str| Named {
        id: id.to_owned().try_into().unwrap(),
        label: label.to_owned(),
    };
    Limits {
        at: path(&["_claude/rateLimit"]),
        window: WindowAt::Each(path(&["unifiedWindows"])),
        used: path(&["utilization"]),
        used_of: UsedOf::One,
        resets: Some(Resets {
            at: path(&["resetsAt"]),
            unit: ResetsIn::Seconds,
        }),
        windows: BTreeMap::from([
            ("five_hour".to_owned(), named("five_hour", "5-hour")),
            ("seven_day".to_owned(), named("weekly", "Weekly")),
        ]),
        ask: None,
    }
}

/// The adapter's `_meta` for one rate-limit event: `windows` as `unifiedWindows`.
fn word(windows: &Value) -> Value {
    json!({ "_claude/rateLimit": { "status": "allowed", "unifiedWindows": windows } })
}

fn alpha(rig: &mut Rig, me: localixd_core::ConnId) -> Value {
    rig.call(me, "_ai.localix/usage/list", json!({}))["usage"][0].clone()
}

fn ids(entry: &Value) -> Vec<String> {
    entry["windows"]
        .as_array()
        .unwrap()
        .iter()
        .map(|window| window["id"].as_str().unwrap().to_owned())
        .collect()
}

#[test]
fn a_window_the_new_account_does_not_name_is_dropped() {
    let limits = BTreeMap::from([(id("alpha"), claude())]);
    let mut rig = Rig::booted(limits, BTreeMap::new(), BTreeMap::new());
    let me = rig.owner();
    let session = rig.new_session(me);
    let now_s = WALL_MS / 1_000;
    // The Pro account, its 5-hour window used up.
    let pro = json!({
        "five_hour": { "utilization": 1.0, "resetsAt": now_s + 3_600 },
        "seven_day": { "utilization": 0.4, "resetsAt": now_s + 86_400 },
    });
    rig.turn(me, &session, Some(word(&pro)), None);
    assert_eq!(ids(&alpha(&mut rig, me)), ["five_hour", "weekly"]);
    // Signed in with the higher plan: a weekly window alone.
    let higher = json!({ "seven_day": { "utilization": 0.02, "resetsAt": now_s + 500_000 } });
    rig.turn(me, &session, Some(word(&higher)), None);
    let listed = alpha(&mut rig, me);
    assert_eq!(
        ids(&listed),
        ["weekly"],
        "the first account's used-up 5-hour window is still shown: {listed}"
    );
}

#[test]
fn a_dropped_windows_reset_does_not_leave_the_new_figure_stale_for_ever() {
    let limits = BTreeMap::from([(id("alpha"), claude())]);
    let mut rig = Rig::booted(limits, BTreeMap::new(), BTreeMap::new());
    let me = rig.owner();
    let session = rig.new_session(me);
    let now_s = WALL_MS / 1_000;
    let pro = json!({ "five_hour": { "utilization": 1.0, "resetsAt": now_s + 60 } });
    rig.turn(me, &session, Some(word(&pro)), None);
    rig.advance(120_000);
    let higher = json!({ "seven_day": { "utilization": 0.02, "resetsAt": now_s + 500_000 } });
    rig.turn(me, &session, Some(word(&higher)), None);
    let listed = alpha(&mut rig, me);
    assert_eq!(
        listed["stale"],
        json!(false),
        "a fresh word from the new account still reads as stale: {listed}"
    );
}

#[test]
fn the_kept_figure_holds_only_what_the_new_account_said() {
    let limits = BTreeMap::from([(id("alpha"), claude())]);
    let mut rig = Rig::booted(limits, BTreeMap::new(), BTreeMap::new());
    let me = rig.owner();
    let session = rig.new_session(me);
    let now_s = WALL_MS / 1_000;
    let pro = json!({
        "five_hour": { "utilization": 1.0, "resetsAt": now_s + 3_600 },
        "seven_day": { "utilization": 0.4, "resetsAt": now_s + 86_400 },
    });
    rig.turn(me, &session, Some(word(&pro)), None);
    let higher = json!({ "seven_day": { "utilization": 0.02, "resetsAt": now_s + 500_000 } });
    rig.turn(me, &session, Some(word(&higher)), None);
    let last = rig
        .kept
        .iter()
        .rev()
        .find_map(|(_, facts)| facts.usage.clone())
        .unwrap();
    let kept: Vec<&str> = last.windows.iter().map(|w| w.id.as_str()).collect();
    assert_eq!(kept, ["weekly"], "daemon.db keeps the old 5-hour window");
}

/// What the daemon kept of `alpha`'s figure, as the store holds it now.
fn kept_windows(rig: &Rig) -> Option<usize> {
    (rig.kept.iter().rev())
        .filter(|(harness, _)| *harness == id("alpha"))
        .find_map(|(_, facts)| facts.usage.as_ref())
        .map(|kept| kept.windows.len())
}

#[test]
fn signing_in_through_the_daemon_forgets_the_figure_until_the_new_account_says_its_own() {
    let limits = BTreeMap::from([(id("alpha"), claude())]);
    let mut rig = Rig::booted(limits, BTreeMap::new(), BTreeMap::new());
    let me = rig.owner();
    let session = rig.new_session(me);
    let now_s = WALL_MS / 1_000;
    let pro = json!({ "five_hour": { "utilization": 1.0, "resetsAt": now_s + 3_600 } });
    rig.turn(me, &session, Some(word(&pro)), None);
    assert_eq!(ids(&alpha(&mut rig, me)), ["five_hour"]);
    // A refused sign-in leaves the account, and its figure, as it was.
    rig.signs(me, "auth/login", false);
    assert_eq!(ids(&alpha(&mut rig, me)), ["five_hour"]);
    // Signed in: the old account's figure is no one's now, here and for the next start.
    rig.signs(me, "auth/login", true);
    assert!(
        ids(&alpha(&mut rig, me)).is_empty(),
        "the old account's figure is still shown"
    );
    assert_eq!(kept_windows(&rig), Some(0));
    let higher = json!({ "seven_day": { "utilization": 0.02, "resetsAt": now_s + 500_000 } });
    rig.turn(me, &session, Some(word(&higher)), None);
    assert_eq!(ids(&alpha(&mut rig, me)), ["weekly"]);
}

#[test]
fn signing_out_forgets_the_figure_and_watchers_are_told() {
    let limits = BTreeMap::from([(id("alpha"), claude())]);
    let mut rig = Rig::booted(limits, BTreeMap::new(), BTreeMap::new());
    let me = rig.owner();
    rig.call(me, "_ai.localix/usage/watch", json!({}));
    let session = rig.new_session(me);
    let now_s = WALL_MS / 1_000;
    let pro = json!({ "seven_day": { "utilization": 0.5, "resetsAt": now_s + 86_400 } });
    rig.turn(me, &session, Some(word(&pro)), None);
    rig.told(me);
    rig.signs(me, "auth/logout", true);
    let changed = rig.notes(me, "_ai.localix/usage/changed");
    assert_eq!(changed.len(), 1, "watchers hear the figure is gone");
    assert_eq!(changed[0]["usage"][0]["windows"], json!([]));
}

#[test]
fn a_sign_in_before_any_figure_was_read_keeps_and_tells_nothing() {
    for (limits, asks) in [(claude(), 0), (crate::asked::asked_limits(), 1)] {
        let limits = BTreeMap::from([(id("alpha"), limits)]);
        let mut rig = Rig::booted(limits, BTreeMap::new(), BTreeMap::new());
        let me = rig.owner();
        rig.call(me, "_ai.localix/usage/watch", json!({}));
        // A program asked that has not answered has said no figure either.
        assert_eq!(rig.asks.len(), asks);
        let session = rig.new_session(me);
        rig.turn(me, &session, None, None);
        rig.told(me);
        rig.signs(me, "auth/login", true);
        rig.signs(me, "auth/logout", true);
        assert_eq!(kept_windows(&rig), None, "an empty figure is kept");
        let changed = rig.notes(me, "_ai.localix/usage/changed");
        assert_eq!(changed, Vec::<Value>::new(), "watchers hear of no figure");
    }
}
