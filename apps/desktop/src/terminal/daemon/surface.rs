//! A terminal of localixd's as a view draws and acts on it (`surface::Surface`): the daemon runs
//! the program and keeps its screen, this keeps the frames it is sent (`screen.rs`) and tells it
//! what the person does: keys, the pointer (`pointer.rs`), the wheel, focus, and this viewer's own
//! scrolling, selection and find. What is told is queued and sent by the connection's writer, and
//! what comes back wakes the view; the window's thread waits only for what it must show at once
//! (a copy's text, a find's count, the link under the pointer), each for at most [`ASK_MOST`].
//!
//! What the contract does not carry yet falls back to doing nothing, marked `GAP` where it is:
//! the program's copy and bell, whether it reads a password, clearing the history, a recount of
//! a find as output comes, and the cell's size in pixels.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::de::DeserializeOwned;

use super::client::{Client, Listener};
use super::params;
use super::pointer::{Pointer, Select, Told};
use super::screen::Screen;
use super::wire::{self, TerminalsExitedNotification, TerminalsFrameNotification};
use crate::lock;
use crate::surface::{
    CellPixels, Count, FindStep, Frame, Geometry, Key, Link, Mouse, OptionMeta, Palette, Routed,
    ScrollTo, Surface,
};

/// The longest the window's thread waits for an answer it must show.
const ASK_MOST: Duration = Duration::from_millis(500);

/// A link asked for: the cell asked about, and what it links to.
type Asked = ((u16, u16), Option<Link>);

/// What the client hears of one terminal and the view reads: its screen, and who to wake.
#[derive(Default)]
struct Shown {
    screen: Mutex<Screen>,
    meta: Mutex<OptionMeta>,
    /// The size last told, so a resize to the same is not sent again.
    size: Mutex<(u16, u16)>,
    changed: Mutex<Option<Arc<dyn Fn() + Send + Sync>>>,
    pointer: Mutex<Pointer>,
    /// Where this viewer's find is, as the daemon last answered.
    found: Mutex<Count>,
    /// The link last asked for and its cell, until a frame changes what the cells hold: the view
    /// asks at every move of the pointer while ⌘ is held.
    link: Mutex<Option<Asked>>,
}

impl Shown {
    fn wake(&self) {
        let changed = lock(&self.changed).clone();
        if let Some(changed) = changed {
            changed();
        }
    }
}

impl Listener for Shown {
    fn frame(&self, frame: &TerminalsFrameNotification) {
        lock(&self.screen).take(frame);
        *lock(&self.link) = None;
        self.wake();
    }

    fn exited(&self, exited: &TerminalsExitedNotification) {
        lock(&self.screen).end(exited.code.as_ref());
        self.wake();
    }

    fn lost(&self, why: &str) {
        log::warn!("a terminal of localixd's is lost: {why}");
        lock(&self.screen).end(None);
        self.wake();
    }
}

/// A terminal the daemon runs, shown in a view; closed in the daemon as it is let go of.
pub struct DaemonSurface {
    client: Client,
    id: String,
    shown: Arc<Shown>,
}

impl DaemonSurface {
    /// The person's shell in `cwd`, `columns` by `lines`, run by the daemon and shown here. The
    /// first frame comes after the answer, so it is heard by this one.
    ///
    /// # Errors
    /// What the daemon answered, or why it could not be reached.
    pub fn open(client: &Client, cwd: &std::path::Path, size: (u16, u16)) -> Result<Self, String> {
        let shown = Arc::new(Shown::default());
        *lock(&shown.size) = size;
        let answer = client.call(wire::OPEN, &params::open_shell(cwd, size))?;
        let opened: wire::TerminalsOpenResult =
            serde_json::from_value(answer).map_err(|why| format!("open's answer: {why}"))?;
        let id = opened.terminal_id;
        // The frames that came before the answer was read had no one to hear them: attached
        // again with its listener in place, the terminal is sent its whole screen.
        let listener: Arc<dyn Listener> = Arc::clone(&shown) as _;
        client.listen(&id, Arc::downgrade(&listener));
        client.call(wire::ATTACH, &params::attach(&id))?;
        Ok(Self {
            client: client.clone(),
            id,
            shown,
        })
    }

    /// `heard` each time a frame of the daemon's changed what the view draws.
    pub fn on_changed(&self, heard: impl Fn() + Send + Sync + 'static) {
        *lock(&self.shown.changed) = Some(Arc::new(heard));
    }

    /// The daemon's id of the terminal.
    #[must_use]
    pub fn id(&self) -> &str {
        &self.id
    }

    fn input(&self, events: Vec<wire::TerminalInput>) {
        if !events.is_empty() {
            self.client
                .tell(wire::INPUT, &params::input(&self.id, events));
        }
    }

    fn scroll(&self, by: i64) {
        if by != 0 {
            self.client
                .tell(wire::SCROLL, &params::scroll(&self.id, by));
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

impl Drop for DaemonSurface {
    fn drop(&mut self) {
        self.client.forget(&self.id);
        self.client.tell(wire::CLOSE, &params::close(&self.id));
    }
}

impl Surface for DaemonSurface {
    fn frame(&self, into: &mut Frame, full: bool) -> bool {
        lock(&self.shown.screen).fill(into, full)
    }

    fn resize(&self, columns: u16, lines: u16, _cell: CellPixels) {
        // GAP: the cell's size in pixels has no place on the wire (a program asking it is told 0).
        let size = (columns.max(1), lines.max(1));
        if std::mem::replace(&mut *lock(&self.shown.size), size) != size {
            self.client
                .tell(wire::RESIZE, &params::resize(&self.id, size));
        }
    }

    fn hidden(&self) {
        // The daemon keeps the screen: the next frame is drawn whole from what is kept here.
    }

    fn colors(&self, palette: &Palette) {
        // GAP: the theme is the view's alone; the daemon answers a program's colour queries
        // from its own.
        lock(&self.shown.screen).theme(palette);
    }

    fn option_meta(&self, meta: OptionMeta) {
        *lock(&self.shown.meta) = meta;
    }

    fn key(&self, key: &Key) -> bool {
        let meta = *lock(&self.shown.meta);
        let Some(event) = super::keys::input(key, meta) else {
            return false;
        };
        self.input(vec![event]);
        true
    }

    fn text(&self, committed: &str) {
        if !committed.is_empty() {
            self.input(vec![wire::typed(committed)]);
        }
    }

    fn mouse(&self, mouse: &Mouse, geometry: &Geometry) -> Routed {
        let (grid, taken) = {
            let screen = lock(&self.shown.screen);
            (screen.grid(), screen.mouse_taken())
        };
        let (routed, told) = lock(&self.shown.pointer).mouse(mouse, geometry, grid, taken);
        for told in told {
            match told {
                Told::Input(event) => self.input(vec![event]),
                Told::Select(select) => self.select(select),
            }
        }
        routed
    }

    fn wheel(&self, lines: i32, mouse: &Mouse, geometry: &Geometry) {
        let (grid, ended) = {
            let screen = lock(&self.shown.screen);
            (screen.grid(), screen.ended())
        };
        // A program that ended takes no input: its history is scrolled as it stands.
        match ended {
            true => self.scroll(-i64::from(lines)),
            false if lines != 0 => {
                self.input(vec![super::pointer::wheel(lines, mouse, geometry, grid)]);
            }
            false => {}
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
        self.input(vec![wire::focused(on)]);
    }

    fn paste(&self, text: &str) {
        if !text.is_empty() {
            self.input(vec![wire::pasted(text)]);
        }
    }

    fn copy(&self) -> Option<String> {
        let copied: wire::TerminalsCopyResult = self.ask(wire::COPY, &params::copy(&self.id))?;
        copied.text.filter(|text| !text.is_empty())
    }

    fn select_all(&self) {
        let all = lock(&self.shown.pointer).select_all();
        if let Told::Select(select) = all {
            self.select(select);
        }
    }

    fn clear(&self) {
        // GAP: the daemon's history cannot be cleared; the shell is asked to draw its prompt
        // again, as Control-L does.
        if !lock(&self.shown.screen).alternate() {
            self.input(vec![wire::typed("\x0c")]);
        }
    }

    fn find(&self, step: &FindStep) -> Count {
        // GAP: the contract has no recount that keeps the current match (the daemon looks in
        // new output itself, but says its count only when asked a step): a recount is the count
        // last answered.
        let Some(asked) = params::find(&self.id, step) else {
            return *lock(&self.shown.found);
        };
        let answer: Option<wire::TerminalsFindResult> = self.ask(wire::FIND, &asked);
        let count = answer.map_or_else(Count::default, |found| Count {
            at: (found.at.as_u64())
                .and_then(|n| usize::try_from(n).ok())
                .unwrap_or(0),
            total: (found.total.as_u64())
                .and_then(|n| usize::try_from(n).ok())
                .unwrap_or(0),
        });
        *lock(&self.shown.found) = count;
        count
    }

    fn link_at(&self, column: u16, y: u16) -> Option<Link> {
        if let Some((at, link)) = lock(&self.shown.link).as_ref()
            && *at == (column, y)
        {
            return link.clone();
        }
        let asked = params::link_at(&self.id, (column, y));
        let answer: Option<wire::TerminalsLinkAtResult> = self.ask(wire::LINK_AT, &asked);
        let uri = answer
            .and_then(|answer| answer.uri)
            .filter(|uri| !uri.is_empty());
        let link = uri.map(|uri| {
            let screen = lock(&self.shown.screen);
            let spans = (screen.row(y).into_iter())
                .map(|row| super::links::stretch(row, &uri, column))
                .collect();
            Link { uri, spans }
        });
        *lock(&self.shown.link) = Some(((column, y), link.clone()));
        link
    }

    fn copied(&self) -> Option<String> {
        None // GAP: the program's copy (OSC 52) as a notification.
    }

    fn rang(&self) -> bool {
        false // GAP: the bell as a notification.
    }

    fn reader_text(&self) -> String {
        lock(&self.shown.screen).text()
    }

    fn hides_input(&self) -> bool {
        false // GAP: whether the program reads a password.
    }

    fn take_offer(&self) {
        // The app offers nothing beside a daemon terminal's prompt yet.
    }
}

#[cfg(test)]
#[path = "surface_tests.rs"]
mod tests;
