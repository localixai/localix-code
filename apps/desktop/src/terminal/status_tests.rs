//! Tests of `status`: the records a terminal keeps of what its program says of its state, each
//! set the daemon tells taking the place of the last.

use super::*;

/// A record of `id` in `state`, as the daemon tells it.
pub(super) fn record(id: &str, state: Doing) -> Status {
    Status {
        id: id.into(),
        state,
        asks: None,
        app: None,
        title: None,
        msg: None,
        progress: None,
        changed: 0,
        round: 0,
    }
}

/// The records after `sets`, each told in turn.
fn after(sets: &[&[(&str, Doing)]]) -> Records {
    let mut records = Records::default();
    for set in sets {
        records.take(set.iter().map(|(id, state)| record(id, *state)).collect());
    }
    records
}

fn states(records: &Records) -> Vec<(String, Doing)> {
    (records.rows().into_iter())
        .map(|row| (row.id, row.state))
        .collect()
}

#[test]
fn a_set_replaces_each_record_whole_and_the_same_again_is_no_change() {
    let progressing = Status {
        app: Some("claude-code".into()),
        progress: Some(10),
        ..record("", Doing::Working)
    };
    let mut records = Records::default();
    assert!(records.take(vec![progressing.clone()]));
    let before = records.changes();
    assert!(!records.take(vec![progressing]));
    assert_eq!(records.changes(), before);
    assert!(records.take(vec![record("", Doing::Working)]));
    let root = &records.rows()[0];
    assert_eq!((root.app.as_deref(), root.progress), (None, None));
    assert!(records.changes() > before);
}

#[test]
fn a_record_left_out_of_a_set_is_gone_and_an_empty_set_takes_all() {
    let mut records = after(&[&[
        ("", Doing::Working),
        ("a", Doing::Working),
        ("a/b", Doing::Blocked),
        ("ab", Doing::Working),
    ]]);
    assert!(records.take(vec![
        record("", Doing::Working),
        record("ab", Doing::Working)
    ]));
    assert_eq!(
        states(&records),
        [
            (String::new(), Doing::Working),
            ("ab".to_string(), Doing::Working)
        ]
    );
    assert!(records.take(vec![]));
    assert!(records.rows().is_empty());
    assert!(!records.take(vec![]), "nothing left to take");
}

#[test]
fn a_child_takes_its_app_from_the_nearest_parent_that_names_one() {
    let named = |id: &str, app: Option<&str>| Status {
        app: app.map(str::to_string),
        ..record(id, Doing::Working)
    };
    let mut records = Records::default();
    records.take(vec![
        named("", Some("claude-code")),
        named("a1", None),
        named("a1/b", Some("helper")),
        named("a1/b/c", None),
        named("x/y", None),
    ]);
    let apps: Vec<(String, Option<String>)> = (records.rows().into_iter())
        .map(|row| (row.id, row.app))
        .collect();
    let app = |name: &str| Some(name.to_string());
    assert_eq!(
        apps,
        [
            (String::new(), app("claude-code")),
            ("a1".into(), app("claude-code")),
            ("a1/b".into(), app("helper")),
            ("a1/b/c".into(), app("helper")),
            ("x/y".into(), app("claude-code")),
        ]
    );
}

#[test]
fn the_most_urgent_is_blocked_then_error_done_working_idle_the_newest_first() {
    let first: &[(&str, Doing)] = &[("", Doing::Idle), ("a", Doing::Working), ("b", Doing::Done)];
    let mut records = after(&[first]);
    assert_eq!(
        records.most_urgent().map(|row| row.state),
        Some(Doing::Done)
    );
    let mut set: Vec<(&str, Doing)> = first.to_vec();
    set.extend([("c", Doing::Error), ("d", Doing::Blocked)]);
    records.take(set.iter().map(|(id, state)| record(id, *state)).collect());
    assert_eq!(
        records.most_urgent().map(|row| row.id),
        Some("d".to_string())
    );
    set.push(("e", Doing::Blocked));
    records.take(set.iter().map(|(id, state)| record(id, *state)).collect());
    assert_eq!(
        records.most_urgent().map(|row| row.id),
        Some("e".to_string()),
        "of two alike, the one told last"
    );
}

#[test]
fn the_person_seeing_takes_what_is_done_or_failed() {
    let mut records = after(&[&[
        ("", Doing::Working),
        ("a", Doing::Blocked),
        ("c", Doing::Done),
        ("d", Doing::Error),
    ]]);
    assert!(records.seen());
    assert_eq!(
        states(&records),
        [
            (String::new(), Doing::Working),
            ("a".to_string(), Doing::Blocked)
        ]
    );
    assert!(!records.seen());
}

#[test]
fn past_the_most_records_the_rest_of_a_set_is_not_kept() {
    let mut records = Records::default();
    let set = (0..MOST + 5).map(|n| record(&format!("r{n:04}"), Doing::Working));
    records.take(set.collect());
    assert_eq!(records.rows().len(), MOST);
}
