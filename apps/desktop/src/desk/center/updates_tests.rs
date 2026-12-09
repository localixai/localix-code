//! How the center says the app's updates and the localixd it keeps.

use super::said;
use crate::desk::center::{Do, Kind};
use crate::update::{DaemonTold, Release, Stage, Told, Version};

fn release(version: Version) -> Release {
    Release {
        version,
        notes: String::new(),
        files: vec![],
    }
}

fn told(stage: Stage, localixd: Option<DaemonTold>) -> Told {
    Told {
        current: "0.9.0".into(),
        stage,
        checked: None,
        unable: None,
        localixd,
    }
}

#[test]
fn nothing_is_said_while_no_update_is_known_or_while_one_is_looked_for() {
    assert!(said(&told(Stage::Idle, None)).is_empty());
    assert!(said(&told(Stage::Checking, None)).is_empty());
}

#[test]
fn an_update_being_fetched_is_work_that_says_how_far_it_is() {
    let stage = Stage::Fetching {
        release: release(Version(0, 9, 1)),
        got: 34_000_000,
        of: Some(92_000_000),
    };
    let events = said(&told(stage, None));
    let [event] = events.as_slice() else {
        panic!("one event: {events:?}");
    };
    assert_eq!(event.kind, Kind::Working);
    assert_eq!(event.title, "Updating Localix Code to 0.9.1");
    assert_eq!(event.detail, "34 of 92 MB");
    assert_eq!(
        event.working.map(|working| working.progress),
        Some(Some(36))
    );
    assert!(
        event.buttons.is_empty(),
        "work in progress has nothing to press"
    );
}

#[test]
fn a_download_of_no_known_size_is_work_with_no_share() {
    let stage = Stage::Fetching {
        release: release(Version(0, 9, 1)),
        got: 5_000_000,
        of: None,
    };
    let events = said(&told(stage, None));
    assert_eq!(events[0].detail, "5 MB");
    assert_eq!(
        events[0].working.map(|working| working.progress),
        Some(None)
    );
}

#[test]
fn an_update_that_is_ready_restarts_from_the_center_and_tells_what_is_new() {
    let stage = Stage::Ready {
        release: release(Version(0, 9, 1)),
    };
    let events = said(&told(stage, None));
    let event = &events[0];
    assert_eq!(event.kind, Kind::Update);
    assert_eq!(
        event.id, "update:0.9.1",
        "one a version: a later one is new again"
    );
    assert_eq!(event.title, "Localix Code 0.9.1 is ready");
    let labels: Vec<_> = event.buttons.iter().map(|button| button.label).collect();
    assert_eq!(labels, ["Restart", "What’s New"]);
    assert_eq!(event.buttons[0].does, Do::Update);
}

#[test]
fn a_failed_update_says_why_and_can_be_tried_again() {
    let stage = Stage::Failed {
        why: "The release could not be read.".into(),
    };
    let events = said(&told(stage, None));
    assert_eq!(events[0].kind, Kind::Unupdated);
    assert_eq!(events[0].detail, "The release could not be read.");
    assert_eq!(events[0].buttons[0].does, Do::Check);
}

#[test]
fn localixd_being_installed_is_work_and_its_failed_update_says_why() {
    let localixd = DaemonTold {
        used: None,
        failed: Some("No space left.".into()),
        installing: Some(Version(0, 4, 0)),
    };
    let events = said(&told(Stage::Idle, Some(localixd)));
    let kinds: Vec<_> = events.iter().map(|event| event.kind).collect();
    assert_eq!(kinds, [Kind::Working, Kind::Unupdated]);
    assert_eq!(events[0].title, "Installing localixd 0.4.0");
    assert_eq!(events[1].detail, "No space left.");
}

#[test]
fn the_strip_reads_work_by_its_share_and_a_ready_update_by_its_buttons() {
    let fetching = Stage::Fetching {
        release: release(Version(0, 9, 1)),
        got: 34_000_000,
        of: Some(92_000_000),
    };
    let work = serde_json::to_value(&said(&told(fetching, None))[0]).unwrap();
    assert_eq!(work["section"], "In Progress");
    assert_eq!(work["tone"], "gray");
    assert_eq!(work["urgent"], false);
    assert_eq!(work["working"], serde_json::json!({ "progress": 36 }));
    let ready = Stage::Ready {
        release: release(Version(0, 9, 1)),
    };
    let update = serde_json::to_value(&said(&told(ready, None))[0]).unwrap();
    assert_eq!(update["section"], "Updates");
    assert!(
        update.get("working").is_none(),
        "only work says how far it is"
    );
    assert_eq!(
        update["buttons"],
        serde_json::json!([
            { "label": "Restart", "role": "act" },
            { "label": "What’s New", "role": "open" },
        ])
    );
}
