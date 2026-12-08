//! Tests of `presence`.

use super::Effect::Enter;
use super::Event::{Appeared, Collapse, Expand, Vanished};
use super::{Presence, State, Support};

fn macos() -> Presence {
    Presence::new(Support::Away)
}

/// A presence whose tabs appeared: the window is on screen.
fn open() -> Presence {
    let mut presence = macos();
    presence.event(Appeared);
    presence
}

#[test]
fn tabs_open_as_the_window() {
    let mut presence = macos();
    assert_eq!(presence.state(), State::Hidden);
    assert_eq!(presence.event(Appeared), vec![Enter(State::Expanded)]);
    assert_eq!(presence.state(), State::Expanded);
    assert_eq!(presence.event(Appeared), vec![]);
    assert_eq!(presence.state(), State::Expanded);
}

#[test]
fn the_person_puts_the_window_away_and_only_they_bring_it_back() {
    let mut presence = open();
    assert_eq!(presence.event(Collapse), vec![Enter(State::Away)]);
    assert_eq!(presence.state(), State::Away);
    // Away, nothing is on screen, and nothing but the person puts the window there.
    for event in [Appeared, Collapse] {
        assert_eq!(presence.event(event), vec![], "{event:?}");
        assert_eq!(presence.state(), State::Away, "{event:?}");
    }
    // Their click on the app (its Dock icon) brings the window back.
    assert_eq!(presence.event(Expand), vec![Enter(State::Expanded)]);
    assert_eq!(presence.event(Expand), vec![]);
}

#[test]
fn without_putting_away_the_window_stays_an_ordinary_one() {
    let mut presence = Presence::new(Support::WindowOnly);
    assert_eq!(presence.event(Appeared), vec![Enter(State::Expanded)]);
    // Its minimize button is the system's own.
    assert_eq!(presence.event(Collapse), vec![]);
    assert_eq!(presence.state(), State::Expanded);
}

#[test]
fn a_window_put_away_with_no_tab_left_is_gone_and_starts_over() {
    let mut presence = open();
    presence.event(Collapse);
    assert_eq!(presence.event(Vanished), vec![Enter(State::Hidden)]);
    assert_eq!(presence.event(Vanished), vec![]);
    assert_eq!(presence.event(Expand), vec![], "nothing to bring back");
    // A later window opens as the window again.
    assert_eq!(presence.event(Appeared), vec![Enter(State::Expanded)]);
}
