//! A session as a view draws and acts on it (`surface::Surface`): its frame from the frames the
//! daemon sent (`daemon/screen.rs`), and what the person does told to the daemon as the contract
//! names it: keys, text, the pointer (`daemon/pointer.rs`), the wheel, focus, pastes, and this
//! viewer's own scrolling, selection and find. What is told is queued and sent by the
//! connection's writer; the window's thread waits only for what it must show at once (a copy's
//! text, a find's count, the link under the pointer), each for at most [`ASK_MOST`]. And what the
//! view offers beside the prompt (an agent's session to go on with), until the person clicks it
//! or types at the prompt.

use std::sync::Arc;
use std::time::Duration;

use serde::de::DeserializeOwned;

use super::super::daemon::pointer::{Pointer, Select, Told};
use super::super::daemon::wire::{self, TerminalInput, types::Merged2};
use super::super::daemon::{keys, links, params};
use super::{Session, read};
use crate::surface::{
    CellPixels, Count, FindStep, Frame, Geometry, Key, Link, Mouse, OptionMeta, Palette, Routed,
    ScrollTo, Surface,
};

/// The longest the window's thread waits for an answer it must show.
const ASK_MOST: Duration = Duration::from_millis(500);

/// A link asked for: the cell asked about, and what it links to.
type Asked = ((u16, u16), Option<Link>);

/// What a session keeps for its view: which Option key is Alt, the size last told, the
/// pointer's state, where this viewer's find is, the link last asked for (until a frame changes
/// what the cells hold: the view asks at every move of the pointer while ⌘ is held), and what
/// the view offers beside the prompt.
#[derive(Default)]
pub(super) struct Viewed {
    meta: OptionMeta,
    size: (u16, u16),
    cell: CellPixels,
    pointer: Pointer,
    found: Count,
    link: Option<Asked>,
    offer: Option<Offer>,
}

impl Viewed {
    /// What a view keeps of a terminal opened at `size`.
    pub(super) fn sized(size: (u16, u16)) -> Self {
        Self {
            size,
            ..Self::default()
        }
    }

    /// A frame came: what the cells hold may have changed.
    pub(super) fn frame_came(&mut self) {
        self.link = None;
    }
}

/// Words the view shows beside the prompt, and what a click on them does.
struct Offer {
    words: String,
    take: Arc<dyn Fn() + Send + Sync>,
}

impl Session {
    /// The view offers `words` beside the shell's prompt from now on, the person's click on them
    /// calling `take` once; none: nothing is offered. It goes as the person types at the prompt.
    pub fn offer(&self, offered: Option<(String, Arc<dyn Fn() + Send + Sync>)>) {
        self.shared.lock().viewed.offer = offered.map(|(words, take)| Offer { words, take });
        self.shared.changed();
    }

    /// What the person typed, `said` as the bytes it stands for: told to the shell's steps and
    /// to what waited for them.
    fn keyed(&self, said: &str) {
        if read::edits_the_line(said) {
            let mut state = self.shared.lock();
            state.shell.typed_in(true);
            // The person is at the prompt: what the view offered there is not wanted now.
            state.viewed.offer = None;
        }
        self.attended(said);
    }

    fn tell(&self, events: Vec<TerminalInput>) {
        if !events.is_empty() {
            self.client
                .tell(wire::INPUT, &params::input(&self.id, events));
        }
    }

    fn select(&self, select: Select) {
        self.client
            .tell(wire::SELECT, &params::select(&self.id, select));
    }

    /// `method`'s answer read as `T`, within [`ASK_MOST`]; none, with a line in the log, when the
    /// daemon refused, did not answer in time, or answered what is not one.
    fn ask<T: DeserializeOwned>(&self, method: &str, params: &impl serde::Serialize) -> Option<T> {
        let answer = self.client.ask(method, params, ASK_MOST);
        let read = answer.and_then(|answer| {
            serde_json::from_value(answer)
                .map_err(|why| format!("an answer of another shape: {why}"))
        });
        read.map_err(|why| log::warn!("{method} of a terminal of localixd's: {why}"))
            .ok()
    }
}

impl Surface for Session {
    fn frame(&self, into: &mut Frame, full: bool) -> bool {
        let mut state = self.shared.lock();
        let drawn = state.screen.fill(into, full);
        let offer = (state.viewed.offer.as_ref()).map(|offer| offer.words.clone());
        // An offer changes nothing the daemon draws: the frame is new for its line.
        let offered = into.offer != offer;
        into.offer = offer;
        drawn || offered
    }

    fn resize(&self, columns: u16, lines: u16, cell: CellPixels) {
        let size = (columns.max(1), lines.max(1));
        {
            let mut state = self.shared.lock();
            let viewed = &mut state.viewed;
            if viewed.size == size && viewed.cell == cell {
                return;
            }
            (viewed.size, viewed.cell) = (size, cell);
        }
        self.client
            .tell(wire::RESIZE, &params::resize(&self.id, size, cell));
    }

    fn hidden(&self) {
        // Out of sight the view keeps nothing drawn: the next frame is whole, from what is kept
        // here of the daemon's screen.
        self.shared.lock().screen.redraw();
    }

    fn colors(&self, palette: &Palette) {
        // The theme is the view's: the daemon answers a program's colour queries from its own.
        self.shared.lock().screen.theme(palette);
    }

    fn option_meta(&self, meta: OptionMeta) {
        self.shared.lock().viewed.meta = meta;
    }

    fn key(&self, key: &Key) -> bool {
        let meta = self.shared.lock().viewed.meta;
        let Some(event) = keys::input(key, meta) else {
            return false;
        };
        self.keyed(&said(&event));
        self.tell(vec![event]);
        true
    }

    fn text(&self, committed: &str) {
        if !committed.is_empty() {
            self.keyed(committed);
            self.tell(vec![wire::typed(committed)]);
        }
    }

    fn mouse(&self, mouse: &Mouse, geometry: &Geometry) -> Routed {
        let (routed, told) = {
            let mut state = self.shared.lock();
            let (grid, taken) = (state.screen.grid(), state.screen.mouse_taken());
            state.viewed.pointer.mouse(mouse, geometry, grid, taken)
        };
        for told in told {
            match told {
                Told::Input(event) => self.tell(vec![event]),
                Told::Select(select) => self.select(select),
            }
        }
        routed
    }

    fn wheel(&self, lines: i32, mouse: &Mouse, geometry: &Geometry) {
        let (grid, ended) = {
            let state = self.shared.lock();
            (state.screen.grid(), state.screen.ended())
        };
        // A program that ended takes no input: its history is scrolled as it stands.
        match ended {
            true if lines != 0 => {
                let by = -i64::from(lines);
                self.client
                    .tell(wire::SCROLL, &params::scroll(&self.id, by));
            }
            false if lines != 0 => {
                self.tell(vec![super::super::daemon::pointer::wheel(
                    lines, mouse, geometry, grid,
                )]);
            }
            _ => {}
        }
    }

    fn scroll_to(&self, to: ScrollTo) {
        let row = match to {
            ScrollTo::Top => Some(0),
            ScrollTo::Row(row) => Some(row),
            ScrollTo::Bottom => None,
        };
        self.client
            .tell(wire::SCROLL_TO, &params::scroll_to(&self.id, row));
    }

    fn focus(&self, on: bool) {
        self.tell(vec![wire::focused(on)]);
    }

    fn paste(&self, text: &str) {
        if !text.is_empty() {
            self.keyed(text);
            self.tell(vec![wire::pasted(text)]);
        }
    }

    fn copy(&self) -> Option<String> {
        let copied: wire::TerminalsCopyResult = self.ask(wire::COPY, &params::copy(&self.id))?;
        copied.text.filter(|text| !text.is_empty())
    }

    fn select_all(&self) {
        let all = self.shared.lock().viewed.pointer.select_all();
        if let Told::Select(select) = all {
            self.select(select);
        }
    }

    fn clear(&self) {
        // The daemon empties the history and sends every viewer the screen anew.
        self.client.tell(wire::CLEAR, &params::clear(&self.id));
    }

    fn find(&self, step: &FindStep) -> Count {
        // A recount keeps the current match: the daemon looks in new output itself and says
        // where its find is in each frame, so the count last answered stands.
        let Some(asked) = params::find(&self.id, step) else {
            return self.shared.lock().viewed.found;
        };
        let answer: Option<wire::TerminalsFindResult> = self.ask(wire::FIND, &asked);
        let read = |n: &wire::Integer| n.as_u64().and_then(|n| usize::try_from(n).ok());
        let count = answer.map_or_else(Count::default, |found| Count {
            at: read(&found.at).unwrap_or(0),
            total: read(&found.total).unwrap_or(0),
        });
        self.shared.lock().viewed.found = count;
        count
    }

    fn link_at(&self, column: u16, y: u16) -> Option<Link> {
        if let Some((at, link)) = self.shared.lock().viewed.link.as_ref()
            && *at == (column, y)
        {
            return link.clone();
        }
        let asked = params::link_at(&self.id, (column, y));
        let answer: Option<wire::TerminalsLinkAtResult> = self.ask(wire::LINK_AT, &asked);
        let uri = (answer.and_then(|answer| answer.uri)).filter(|uri| !uri.is_empty());
        let mut state = self.shared.lock();
        let link = uri.map(|uri| {
            let spans = (state.screen.row(y).into_iter())
                .map(|row| links::stretch(row, &uri, column))
                .collect();
            Link { uri, spans }
        });
        state.viewed.link = Some(((column, y), link.clone()));
        link
    }

    fn copied(&self) -> Option<String> {
        self.shared.lock().heard.copied.take()
    }

    fn rang(&self) -> bool {
        std::mem::take(&mut self.shared.lock().heard.rang)
    }

    fn reader_text(&self) -> String {
        self.shared.lock().screen.text()
    }

    fn hides_input(&self) -> bool {
        self.shared.lock().heard.secret
    }

    fn take_offer(&self) {
        let taken = self.shared.lock().viewed.offer.take();
        if let Some(offer) = taken {
            (offer.take)();
            self.shared.changed();
        }
    }
}

/// The bytes `event` stands for, as far as what the person typed is weighed: a key of theirs
/// that may put something on a shell's line (`read::edits_the_line`), or one that moves about
/// it, which starts with an escape.
fn said(event: &TerminalInput) -> String {
    let pressed = match event {
        Merged2::Object3(typed) => return typed.text.clone(),
        Merged2::Object4(pasted) => return pasted.text.clone(),
        Merged2::Object5(pressed) => pressed,
        Merged2::Object(_) | Merged2::Object2(_) | Merged2::Object6(_) => return "\x1b[".into(),
    };
    let held = |held: Option<bool>| held.unwrap_or(false);
    let mods = pressed.mods.as_ref();
    let (ctrl, alt) = (
        held(mods.and_then(|mods| mods.ctrl)),
        held(mods.and_then(|mods| mods.alt)),
    );
    match pressed.code.as_str() {
        "ArrowUp" => "\x1b[A".into(),
        "ArrowDown" => "\x1b[B".into(),
        "Enter" | "NumpadEnter" => "\r".into(),
        "Tab" => "\t".into(),
        "Backspace" => "\x7f".into(),
        "Escape" => "\x1b".into(),
        _ => match &pressed.text {
            Some(text) if alt => format!("\x1b{text}"),
            Some(text) if ctrl => (text.bytes().take(1))
                .map(|byte| char::from(byte & 0x1f))
                .collect(),
            Some(text) => text.clone(),
            None => "\x1b[".into(),
        },
    }
}

#[cfg(test)]
#[path = "surface_tests.rs"]
mod tests;
