//! The pointer over a daemon's terminal: to the program while it takes the mouse, else the
//! viewer's own selection by the gestures the app's own terminal knows.

use serde_json::{Value, json};

use super::{Pointer, Select, Told, wheel};
use crate::surface::{Button, Edge, Geometry, Mods, Mouse, MouseAction, Routed};

/// 80 by 24 cells of 10 by 20 pixels, a gutter of 4 at the left and the top.
const GEOMETRY: Geometry = Geometry {
    width: 808,
    height: 488,
    cell_width: 10,
    cell_height: 20,
    pad_top: 4,
    pad_bottom: 4,
    pad_left: 4,
    pad_right: 4,
};
const GRID: (u16, u16) = (80, 24);
const MS: u64 = 1_000_000;

/// The pointer over cell `(x, y)`, doing `action` with `button`, at `ms` milliseconds.
fn at(x: u16, y: u16, action: MouseAction, button: Option<Button>, ms: u64) -> Mouse {
    Mouse {
        x: 4.0 + f32::from(x) * 10.0 + 5.0,
        y: 4.0 + f32::from(y) * 20.0 + 10.0,
        button,
        action,
        mods: Mods::default(),
        time_ns: ms * MS,
    }
}

fn press(x: u16, y: u16, ms: u64) -> Mouse {
    at(x, y, MouseAction::Press, Some(Button::Left), ms)
}

fn drag(x: u16, y: u16, ms: u64) -> Mouse {
    at(x, y, MouseAction::Motion, Some(Button::Left), ms)
}

fn release(x: u16, y: u16, ms: u64) -> Mouse {
    at(x, y, MouseAction::Release, Some(Button::Left), ms)
}

fn input(told: &[Told]) -> Vec<Value> {
    (told.iter())
        .map(|told| match told {
            Told::Input(event) => serde_json::to_value(event).unwrap(),
            Told::Select(select) => panic!("a selection where input was meant: {select:?}"),
        })
        .collect()
}

fn selects(told: &[Told]) -> Vec<Select> {
    (told.iter())
        .map(|told| match told {
            Told::Select(select) => *select,
            Told::Input(event) => panic!("input where a selection was meant: {event:?}"),
        })
        .collect()
}

#[test]
fn a_program_that_takes_the_mouse_is_told_it_in_cells_with_the_button_held_through_a_drag() {
    let mut pointer = Pointer::default();
    let mut shifted = press(3, 1, 0);
    shifted.mods = Mods(Mods::SHIFT);
    let (routed, told) = pointer.mouse(&shifted, &GEOMETRY, GRID, true);
    assert_eq!(routed, Routed::Program);
    assert_eq!(
        input(&told),
        [
            json!({"type": "mouse", "action": "press", "button": "left", "x": 3, "y": 1, "mods": {"shift": true}})
        ]
    );
    let (_, told) = pointer.mouse(
        &at(5, 2, MouseAction::Motion, None, 5),
        &GEOMETRY,
        GRID,
        true,
    );
    assert_eq!(
        input(&told),
        [json!({"type": "mouse", "action": "move", "button": "left", "x": 5, "y": 2})]
    );
    let (_, told) = pointer.mouse(&release(5, 2, 9), &GEOMETRY, GRID, true);
    assert_eq!(
        input(&told),
        [json!({"type": "mouse", "action": "release", "button": "left", "x": 5, "y": 2})]
    );
    let (_, told) = pointer.mouse(
        &at(6, 2, MouseAction::Motion, None, 12),
        &GEOMETRY,
        GRID,
        true,
    );
    assert_eq!(
        input(&told),
        [json!({"type": "mouse", "action": "move", "x": 6, "y": 2})],
        "no button is held once it is let go"
    );
}

#[test]
fn with_option_held_the_pointer_selects_even_in_a_program_that_takes_the_mouse() {
    let mut pointer = Pointer::default();
    let mut optioned = press(3, 1, 0);
    optioned.mods = Mods(Mods::ALT);
    let (routed, told) = pointer.mouse(&optioned, &GEOMETRY, GRID, true);
    assert_eq!(routed, Routed::Selection { scroll: None });
    assert!(told.is_empty(), "a first press selects nothing yet");
}

#[test]
fn a_drag_selects_from_where_it_was_pressed_and_a_click_clears_it() {
    let mut pointer = Pointer::default();
    let (_, told) = pointer.mouse(&press(2, 1, 0), &GEOMETRY, GRID, false);
    assert!(told.is_empty());
    let (_, told) = pointer.mouse(&drag(2, 1, 5), &GEOMETRY, GRID, false);
    assert!(
        told.is_empty(),
        "a pointer that stays in its cell selects nothing"
    );
    let (routed, told) = pointer.mouse(&drag(7, 3, 10), &GEOMETRY, GRID, false);
    assert_eq!(routed, Routed::Selection { scroll: None });
    assert_eq!(selects(&told), [Select::Start(2, 1), Select::Extend(7, 3)]);
    let (_, told) = pointer.mouse(&drag(9, 3, 15), &GEOMETRY, GRID, false);
    assert_eq!(selects(&told), [Select::Extend(9, 3)]);
    let (_, told) = pointer.mouse(&release(9, 3, 20), &GEOMETRY, GRID, false);
    assert!(told.is_empty());
    let (_, told) = pointer.mouse(&press(0, 0, 2_000), &GEOMETRY, GRID, false);
    assert_eq!(selects(&told), [Select::Clear], "a single click clears it");
    let (_, told) = pointer.mouse(&press(0, 0, 4_000), &GEOMETRY, GRID, false);
    assert!(told.is_empty(), "nothing is left to clear");
}

#[test]
fn two_clicks_select_a_word_and_three_its_line_and_a_drag_then_extends() {
    let mut pointer = Pointer::default();
    pointer.mouse(&press(4, 2, 0), &GEOMETRY, GRID, false);
    pointer.mouse(&release(4, 2, 50), &GEOMETRY, GRID, false);
    let (_, told) = pointer.mouse(&press(4, 2, 200), &GEOMETRY, GRID, false);
    assert_eq!(selects(&told), [Select::Word(4, 2)]);
    pointer.mouse(&release(4, 2, 250), &GEOMETRY, GRID, false);
    let (_, told) = pointer.mouse(&press(4, 2, 400), &GEOMETRY, GRID, false);
    assert_eq!(selects(&told), [Select::Line(4, 2)]);
    let (_, told) = pointer.mouse(&drag(4, 5, 450), &GEOMETRY, GRID, false);
    assert_eq!(selects(&told), [Select::Extend(4, 5)]);
    pointer.mouse(&release(4, 5, 500), &GEOMETRY, GRID, false);
    // Too late for a fourth: a single click, which clears.
    let (_, told) = pointer.mouse(&press(4, 5, 1_500), &GEOMETRY, GRID, false);
    assert_eq!(selects(&told), [Select::Clear]);
    // Two quick clicks in different cells are two single clicks.
    pointer.mouse(&press(1, 1, 1_600), &GEOMETRY, GRID, false);
    let (_, told) = pointer.mouse(&press(9, 9, 1_700), &GEOMETRY, GRID, false);
    assert!(told.is_empty());
}

#[test]
fn a_selection_dragged_past_an_edge_asks_the_view_to_scroll_and_ends_at_the_grids_edge() {
    let mut pointer = Pointer::default();
    pointer.mouse(&press(5, 5, 0), &GEOMETRY, GRID, false);
    let mut above = drag(5, 0, 10);
    above.y = -15.0;
    let (routed, told) = pointer.mouse(&above, &GEOMETRY, GRID, false);
    assert_eq!(
        routed,
        Routed::Selection {
            scroll: Some(Edge::Top)
        }
    );
    assert_eq!(selects(&told), [Select::Start(5, 5), Select::Extend(5, 0)]);
    let mut below = drag(90, 0, 20);
    below.y = 900.0;
    let (routed, told) = pointer.mouse(&below, &GEOMETRY, GRID, false);
    assert_eq!(
        routed,
        Routed::Selection {
            scroll: Some(Edge::Bottom)
        }
    );
    assert_eq!(selects(&told), [Select::Extend(79, 23)]);
}

#[test]
fn the_wheel_is_told_where_it_turned_negative_toward_older_rows() {
    let mut up = at(3, 4, MouseAction::Motion, None, 0);
    up.mods = Mods(Mods::ALT);
    let told = serde_json::to_value(wheel(3, &up, &GEOMETRY, GRID)).unwrap();
    assert_eq!(
        told,
        json!({"type": "wheel", "by": -3, "x": 3, "y": 4, "mods": {"alt": true}})
    );
    let down = at(0, 0, MouseAction::Motion, None, 0);
    let told = serde_json::to_value(wheel(-5_000, &down, &GEOMETRY, GRID)).unwrap();
    assert_eq!(told["by"], 1000, "the contract's bound");
}
