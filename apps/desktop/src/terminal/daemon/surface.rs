//! A terminal of localixd's as a view draws and acts on it (`surface::Surface`): the daemon runs
//! the program and keeps its screen, this keeps the frames it is sent (`screen.rs`) and tells it
//! what the person does. Nothing waits on the daemon from the window's thread: what is told is
//! queued and sent by the connection's writer, and what comes back wakes the view.
//!
//! What the contract does not carry yet falls back to doing nothing, marked `GAP` where it is:
//! the selection, a copy, a find, a link under the pointer, the pointer in a program that takes
//! it, the program's copy and bell, whether it reads a password, and the cell's size in pixels.

use std::sync::{Arc, Mutex};

use super::client::{Client, Listener};
use super::params;
use super::screen::Screen;
use super::wire::{self, TerminalsExitedNotification, TerminalsFrameNotification};
use crate::lock;
use crate::surface::{
    CellPixels, Count, FindStep, Frame, Geometry, Key, KeyCode, Link, Mouse, OptionMeta, Palette,
    Routed, ScrollTo, Surface,
};

/// What the client hears of one terminal and the view reads: its screen, and who to wake.
#[derive(Default)]
struct Shown {
    screen: Mutex<Screen>,
    meta: Mutex<OptionMeta>,
    /// The size last told, so a resize to the same is not sent again.
    size: Mutex<(u16, u16)>,
    changed: Mutex<Option<Arc<dyn Fn() + Send + Sync>>>,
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

    fn mouse(&self, _mouse: &Mouse, _geometry: &Geometry) -> Routed {
        // GAP: the pointer (a program's mouse reports, the selection) waits for the contract's
        // `mouse` input and per-viewer selection.
        Routed::Nothing
    }

    fn wheel(&self, lines: i32, _mouse: &Mouse, _geometry: &Geometry) {
        let alternate = lock(&self.shown.screen).alternate();
        if alternate {
            // A full-screen program scrolls by its arrows, as a terminal's alternate scroll does.
            let code = if lines > 0 {
                KeyCode::ArrowUp
            } else {
                KeyCode::ArrowDown
            };
            let arrow = Key {
                code,
                ..Key::default()
            };
            let meta = *lock(&self.shown.meta);
            let events: Vec<_> = (0..lines.unsigned_abs().min(64))
                .filter_map(|_| super::keys::input(&arrow, meta))
                .collect();
            self.input(events);
            return;
        }
        self.scroll(-i64::from(lines));
    }

    fn scroll_to(&self, to: ScrollTo) {
        let (offset, total) = {
            let screen = lock(&self.shown.screen);
            (screen.offset(), screen.rows_in_all())
        };
        let target = match to {
            ScrollTo::Top => 0,
            ScrollTo::Bottom => total,
            ScrollTo::Row(row) => row,
        };
        let by = i64::try_from(target).unwrap_or(i64::MAX) - i64::try_from(offset).unwrap_or(0);
        self.scroll(by);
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
        None // GAP: per-viewer selection and copy.
    }

    fn select_all(&self) {
        // GAP: per-viewer selection.
    }

    fn clear(&self) {
        // GAP: the daemon's history cannot be cleared; the shell is asked to draw its prompt
        // again, as Control-L does.
        if !lock(&self.shown.screen).alternate() {
            self.input(vec![wire::typed("\x0c")]);
        }
    }

    fn find(&self, _step: &FindStep) -> Count {
        Count::default() // GAP: per-viewer find.
    }

    fn link_at(&self, _column: u16, _y: u16) -> Option<Link> {
        None // GAP: linkAt.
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
