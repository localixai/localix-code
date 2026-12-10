//! Tests of `lines`: the line each record of a program's state has for the person, kept in place
//! while the program flips and let go of once the person typed and it went on.

use super::super::tests::record;
use super::super::{Doing, Records, Status};

/// The one record of a program: its root in `state`, saying `msg`.
fn root(state: Doing, msg: Option<&str>) -> Vec<Status> {
    vec![Status {
        app: Some("claude-code".into()),
        msg: msg.map(str::to_string),
        ..record("", state)
    }]
}

/// The lines of `records`, as the Event Center reads them: id, state and round.
fn lines(records: &Records) -> Vec<(String, Doing, u64)> {
    (records.lines().into_iter())
        .map(|line| (line.id, line.state, line.round))
        .collect()
}

#[test]
fn a_record_flipping_its_state_keeps_one_line_until_the_person_types() {
    let mut records = Records::default();
    records.take(root(Doing::Blocked, None));
    let first = lines(&records);
    assert_eq!(first.len(), 1);
    assert_eq!(first[0].1, Doing::Blocked);
    let lined = records.lined();
    // At work and waiting again, over and over, with no one at the terminal: the one line as
    // it was, and nothing new to tell.
    for _ in 0..50 {
        records.take(root(Doing::Working, None));
        records.take(root(Doing::Blocked, None));
    }
    assert_eq!(lines(&records), first);
    assert_eq!(records.lined(), lined, "no line changed");
    // At work, the line stays while no one has looked: what waited is still to be seen.
    records.take(root(Doing::Working, None));
    assert_eq!(lines(&records), first);
    // The person typed: the line goes once the program goes on, and what waits after is a
    // line of its own.
    records.seen();
    assert!(records.lines().is_empty());
    records.take(root(Doing::Blocked, None));
    let again = lines(&records);
    assert_eq!(again.len(), 1);
    assert_ne!(again[0].2, first[0].2, "a new round");
}

#[test]
fn a_record_still_waiting_when_the_person_types_is_a_new_line_when_it_asks_again() {
    let mut records = Records::default();
    records.take(root(Doing::Blocked, Some("first?")));
    let first = lines(&records)[0].2;
    records.seen();
    // Still waiting: its line stays.
    assert_eq!(lines(&records)[0].2, first);
    records.take(root(Doing::Blocked, Some("second?")));
    let line = &records.lines()[0];
    assert_ne!(line.round, first);
    assert_eq!(line.msg.as_deref(), Some("second?"));
}
