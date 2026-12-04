//! The status bar's Git: each window follows the project it shows, once, and lets go of the
//! one before.

use super::super::tests::{caller, desk};
use crate::testing::Scratch;

/// The project each window's status bar follows, by window.
fn followed(desk: &super::super::Desk) -> Vec<(Option<i64>, crate::projects::ProjectId)> {
    let mut all: Vec<_> = (crate::lock(&desk.gits.statuses).iter())
        .map(|(window, held)| (*window, held.project))
        .collect();
    all.sort_by_key(|(window, _)| *window);
    all
}

#[test]
fn each_window_follows_the_project_it_shows_and_lets_go_of_the_one_before() {
    let (one, two) = (Scratch::new(), Scratch::new());
    let desk = desk();
    let first = caller(&desk, one.path(), None).project.id;
    let second = caller(&desk, two.path(), None).project.id;
    let (a, b) = (crate::projects::key(first), crate::projects::key(second));

    desk.status_follows(&a, Some(1));
    desk.status_follows(&a, Some(1));
    assert_eq!(followed(&desk), vec![(Some(1), first)]);

    desk.status_follows(&b, Some(2));
    assert_eq!(followed(&desk), vec![(Some(1), first), (Some(2), second)]);

    desk.status_follows(&b, Some(1));
    assert_eq!(followed(&desk), vec![(Some(1), second), (Some(2), second)]);

    // What names no project changes nothing.
    desk.status_follows("window", Some(1));
    assert_eq!(followed(&desk), vec![(Some(1), second), (Some(2), second)]);
}
