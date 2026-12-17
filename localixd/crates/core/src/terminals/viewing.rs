//! What a connection does with its own view of a terminal (`view.rs`), once the terminal is
//! reached (S1): scroll it by rows or to a row, select, copy, find, ask what a cell links to and
//! the stretch of the rows shown it covers.
//! Only a connection viewing the terminal has a view: another is refused with `-32602`. A change
//! of a view is drawn at once for that viewer alone; the others are not sent anything by it.

use localixd_contracts::ext::terminal_view::{
    TerminalsCopyResult, TerminalsFindResult, TerminalsLinkAtResult,
};
use localixd_contracts::wire::Count;
use localixd_vt::Engine;

use super::screen::mark;
use super::terminal::Terminal;
use super::{Call, Terminals, empty, invalid};
use crate::World;
use crate::machine::Caller;
use localixd_contracts::wire::Whole;

impl Terminals {
    /// A call on a connection's own view of the open terminal at `at`.
    pub(super) fn on_view(&mut self, world: &mut World, from: Caller, at: usize, call: Call) {
        let Some(terminal) = self.open.get_mut(at) else {
            return;
        };
        let Some(id) = call.terminal().cloned() else {
            return;
        };
        let Some(viewer) = terminal.viewers.get_mut(&from.conn) else {
            let error = invalid(&id, "this connection does not view it: attach first");
            return world.answer(from.conn, from.req, Err(error));
        };
        let engine = &terminal.screen;
        match call {
            Call::Scroll(p) => viewer.scroll_by(engine, i64::from(p.by)),
            Call::ScrollTo(p) => viewer.scroll_to(engine, p.row.map(Whole::get)),
            Call::Select(p) => {
                if !viewer.select(engine, &p.select) {
                    let error = invalid(&id, "a cell outside the rows it is shown");
                    return world.answer(from.conn, from.req, Err(error));
                }
            }
            Call::Find(p) => {
                let (current, total) = viewer.find(engine, &p.find);
                let count = |n: usize| Count::new(u64::try_from(n).unwrap_or(u64::MAX)).ok();
                let (Some(at_match), Some(total)) = (count(current), count(total)) else {
                    return;
                };
                let result = TerminalsFindResult {
                    at: at_match,
                    total,
                    meta: None,
                };
                world.answer_with(from.conn, from.req, &result);
                return terminal.send_frames(world);
            }
            Call::Copy(_) => {
                let look = viewer.look(engine);
                terminal.show(look);
                let result = TerminalsCopyResult {
                    text: look.selected.and_then(|_| terminal.screen.selection_text()),
                    meta: None,
                };
                return world.answer_with(from.conn, from.req, &result);
            }
            Call::LinkAt(p) => {
                let (x, y) = (p.x.get(), p.y.get());
                let look = viewer.look(engine);
                let inside = viewer.cell(engine, x, y).is_some();
                terminal.show(look);
                let result = linked(terminal, inside.then_some((x, y)));
                return world.answer_with(from.conn, from.req, &result);
            }
            Call::Open(_)
            | Call::List(_)
            | Call::Follow(_)
            | Call::Unfollow(_)
            | Call::Attach(_)
            | Call::Detach(_)
            | Call::Input(_)
            | Call::Resize(_)
            | Call::Text(_)
            | Call::Snapshot(_)
            | Call::Wait(_)
            | Call::Close(_)
            | Call::Clear(_)
            | Call::OfProcess(_) => {}
        }
        world.answer(from.conn, from.req, Ok(empty()));
        terminal.send_frames(world);
    }
}

/// What links the cell at `at` (none, a cell outside the rows it is shown) of `terminal`, as its
/// engine is set to the viewer's look: the address and the stretches of the screen it covers.
fn linked(terminal: &mut Terminal, at: Option<(u64, u64)>) -> TerminalsLinkAtResult {
    let link = at.and_then(|(x, y)| {
        let (x, y) = (u16::try_from(x).ok()?, u16::try_from(y).ok()?);
        terminal.screen.link_at(x, y)
    });
    let stretches =
        (link.as_ref()).map(|link| link.spans.iter().copied().filter_map(mark).collect());
    TerminalsLinkAtResult {
        uri: link.map(|link| link.uri),
        stretches,
        meta: None,
    }
}
