//! The person's pointer over a terminal of localixd's, as the contract takes it: in cells, never
//! pixels. While the program reads the mouse (the frame's `mouseTaken`) and Option is not held,
//! the pointer is the program's (a `mouse` input, the button kept held through a drag); else it
//! is the viewer's own selection, made by the gestures the app's own terminal knows: a drag
//! selects from the cell it was pressed in, two clicks a word, three a line, a click clears; a
//! drag past the grid's top or bottom asks the view to scroll on. Pure: what to tell the daemon
//! is returned, and `surface.rs` tells it.

use super::wire::{self, TerminalInput};
use crate::surface::{Button, Edge, Geometry, Mods, Mouse, MouseAction, Routed};

/// Two presses in one cell this close in time are a double (or triple) click, as the app's own
/// terminal counts them.
const REPEAT_NS: u64 = 500_000_000;
/// The rows a wheel event may move, as the contract bounds it.
const WHEEL_MOST: i64 = 1000;

/// What a viewer does to its own selection, by cells of the rows it is shown.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::terminal) enum Select {
    Start(u16, u16),
    Extend(u16, u16),
    Word(u16, u16),
    Line(u16, u16),
    All,
    Clear,
}

/// What a pointer event tells the daemon.
#[derive(Debug, Clone, PartialEq)]
pub(in crate::terminal) enum Told {
    Input(TerminalInput),
    Select(Select),
}

/// What is kept of the pointer between its events.
#[derive(Debug, Default)]
pub(in crate::terminal) struct Pointer {
    /// The button the program was told is down.
    held: Option<Button>,
    /// The last press: when, where, and which of a run of clicks it was (1 to 3).
    last: Option<(u64, (u16, u16), u8)>,
    /// A press not let go of yet, outside the program: the cell a drag selects from.
    anchor: Option<(u16, u16)>,
    /// The drag has made a selection, so a move extends it.
    started: bool,
    /// Something is selected that a click should clear.
    selected: bool,
}

impl Pointer {
    /// `mouse` over a grid of `(columns, lines)` drawn in `geometry`, `taken` while the program
    /// reads the mouse: where it went, and what the daemon is told.
    pub(in crate::terminal) fn mouse(
        &mut self,
        mouse: &Mouse,
        geometry: &Geometry,
        grid: (u16, u16),
        taken: bool,
    ) -> (Routed, Vec<Told>) {
        let here = cell(mouse, geometry, grid);
        if taken && !mouse.mods.has(Mods::ALT) {
            return (Routed::Program, vec![self.programs(mouse, here)]);
        }
        let told = match mouse.action {
            MouseAction::Press => self.pressed(mouse.time_ns, here),
            MouseAction::Motion => self.dragged(here),
            MouseAction::Release => {
                self.anchor = None;
                vec![]
            }
        };
        let scroll = match mouse.action {
            MouseAction::Motion if self.started => edge(mouse, geometry),
            MouseAction::Press | MouseAction::Motion | MouseAction::Release => None,
        };
        (Routed::Selection { scroll }, told)
    }

    /// Everything selected, as the menu's Select All asks.
    pub(in crate::terminal) fn select_all(&mut self) -> Told {
        self.selected = true;
        Told::Select(Select::All)
    }

    /// The pointer as the program is told it.
    fn programs(&mut self, mouse: &Mouse, (x, y): (u16, u16)) -> Told {
        let (action, button) = match mouse.action {
            MouseAction::Press => {
                self.held = mouse.button;
                (wire::Pointed::Press, mouse.button)
            }
            MouseAction::Release => (wire::Pointed::Release, self.held.take().or(mouse.button)),
            MouseAction::Motion => (wire::Pointed::Move, self.held),
        };
        let mods = super::keys::mods(mouse.mods);
        Told::Input(wire::pointed(action, button, (x, y), mods))
    }

    fn pressed(&mut self, time: u64, here: (u16, u16)) -> Vec<Told> {
        let again = (self.last)
            .filter(|(at, cell, _)| *cell == here && time.saturating_sub(*at) <= REPEAT_NS);
        let clicks = again.map_or(1, |(_, _, clicks)| clicks % 3 + 1);
        self.last = Some((time, here, clicks));
        let (x, y) = here;
        self.anchor = Some(here);
        match clicks {
            1 => {
                self.started = false;
                let had = std::mem::take(&mut self.selected);
                had.then_some(Told::Select(Select::Clear))
                    .into_iter()
                    .collect()
            }
            2 => self.made(Select::Word(x, y)),
            _ => self.made(Select::Line(x, y)),
        }
    }

    /// A selection made at a press, which a drag then extends.
    fn made(&mut self, select: Select) -> Vec<Told> {
        self.started = true;
        self.selected = true;
        vec![Told::Select(select)]
    }

    fn dragged(&mut self, (x, y): (u16, u16)) -> Vec<Told> {
        let Some(anchor) = self.anchor else {
            return vec![];
        };
        if self.started {
            return vec![Told::Select(Select::Extend(x, y))];
        }
        if anchor == (x, y) {
            return vec![];
        }
        self.started = true;
        self.selected = true;
        vec![
            Told::Select(Select::Start(anchor.0, anchor.1)),
            Told::Select(Select::Extend(x, y)),
        ]
    }
}

/// The wheel turned by `lines` (more than 0 toward history) over the pointer's cell: the event
/// the daemon takes, which reports it to a program that reads the mouse, sends arrows to a
/// full-screen one that asked, and else moves this viewer's rows.
pub(in crate::terminal) fn wheel(
    lines: i32,
    mouse: &Mouse,
    geometry: &Geometry,
    grid: (u16, u16),
) -> TerminalInput {
    let by = (-i64::from(lines)).clamp(-WHEEL_MOST, WHEEL_MOST);
    let mods = super::keys::mods(mouse.mods);
    wire::wheeled(by, cell(mouse, geometry, grid), mods)
}

/// The cell under the pointer, held to the grid.
fn cell(mouse: &Mouse, geometry: &Geometry, (columns, lines): (u16, u16)) -> (u16, u16) {
    let at = |pixel: f32, pad: u32, size: u32, cells: u16| {
        let n = ((f64::from(pixel) - f64::from(pad)) / f64::from(size.max(1))).floor();
        let most = f64::from(cells.saturating_sub(1));
        #[expect(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "held to the grid's columns or rows just before"
        )]
        let n = n.clamp(0.0, most) as u16;
        n
    };
    (
        at(mouse.x, geometry.pad_left, geometry.cell_width, columns),
        at(mouse.y, geometry.pad_top, geometry.cell_height, lines),
    )
}

/// The edge of the grid a drag went past, if any.
fn edge(mouse: &Mouse, geometry: &Geometry) -> Option<Edge> {
    let y = f64::from(mouse.y);
    let bottom = f64::from(geometry.height.saturating_sub(geometry.pad_bottom));
    if y < f64::from(geometry.pad_top) {
        Some(Edge::Top)
    } else if y >= bottom {
        Some(Edge::Bottom)
    } else {
        None
    }
}

#[cfg(test)]
#[path = "pointer_tests.rs"]
mod tests;
