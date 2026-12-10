//! libghostty-vt behind the port (`crate::port`): each method is the core's own, as the desktop
//! has them, so the port adds no behaviour of its own and the core's tests hold for it.

use localixd_contracts::time::Now;

use super::{Anchor, Core, Render};
use crate::frame::{
    CellPixels, Content, Count, Edge, FindStep, Frame, Geometry, Key, Link, Mouse, OptionMeta,
    Palette, Place, Said, ScrollTo, Scrollbar, Selecting, Span,
};
use crate::port::{Engine, Refused, View};

impl Engine for Core {
    type View = Render;
    type Anchor = Anchor;

    fn new(rows: u16, columns: u16) -> Result<Self, Refused> {
        Self::new(rows, columns)
    }

    fn view(&self) -> Result<Render, Refused> {
        Render::new()
    }

    fn feed(&mut self, bytes: &[u8], now: Now) {
        self.feed(bytes, now);
    }

    fn hold_due(&self) -> Option<Now> {
        self.hold_due()
    }

    fn let_go_if_due(&mut self, now: Now) -> bool {
        self.let_go_if_due(now)
    }

    fn synchronized(&self) -> bool {
        self.synchronized()
    }

    fn replies(&mut self) -> Vec<u8> {
        self.replies()
    }

    fn said(&mut self) -> Vec<Said> {
        self.said()
    }

    fn size(&self) -> (u16, u16) {
        self.size()
    }

    fn cell_pixels(&self) -> CellPixels {
        self.cell_pixels()
    }

    fn cursor(&self) -> (u16, u16) {
        self.cursor()
    }

    fn cursor_visible(&self) -> bool {
        self.cursor_visible()
    }

    fn application_cursor(&self) -> bool {
        self.application_cursor()
    }

    fn resize(&mut self, rows: u16, columns: u16, cell: CellPixels) -> Result<(), Refused> {
        self.resize(rows, columns, cell)
    }

    fn keep_history(&mut self, lines: usize, bytes: usize) -> Result<(), Refused> {
        self.keep_history(lines, bytes)
    }

    fn clear_history(&mut self) {
        self.clear_history();
    }

    fn set_colors(&mut self, palette: &Palette) {
        self.set_colors(palette);
    }

    fn encode_key(&mut self, key: &Key, meta: OptionMeta) -> Vec<u8> {
        self.encode_key(key, meta)
    }

    fn encode_mouse(&mut self, mouse: &Mouse, geometry: &Geometry, held: bool) -> Vec<u8> {
        self.encode_mouse(mouse, geometry, held)
    }

    fn paste_bytes(&self, text: &str) -> Vec<u8> {
        self.paste_bytes(text)
    }

    fn focus_report(&self, on: bool) -> Vec<u8> {
        self.focus_report(on)
    }

    fn alternate(&self) -> bool {
        self.alternate()
    }

    fn mouse_tracking(&self) -> bool {
        self.mouse_tracking()
    }

    fn bracketed_paste(&self) -> bool {
        self.bracketed_paste()
    }

    fn alternate_scroll(&self) -> bool {
        self.alternate_scroll()
    }

    fn scroll(&mut self, rows: isize) {
        self.scroll(rows);
    }

    fn scroll_to(&mut self, to: ScrollTo) {
        self.scroll_to(to);
    }

    fn select(&mut self, mouse: &Mouse, geometry: &Geometry) -> Option<Edge> {
        self.select(mouse, geometry)
    }

    fn select_all(&mut self) {
        self.select_all();
    }

    fn selection_text(&self) -> Option<String> {
        self.selection_text()
    }

    fn find(&mut self, step: &FindStep) -> Count {
        self.find(step)
    }

    fn found_in_view(&mut self, top: u64, lines: u16) -> (Vec<Span>, Option<Span>) {
        self.found_in_view(top, lines)
    }

    fn link_at(&self, column: u16, y: u16) -> Option<Link> {
        self.link_at(column, y)
    }

    fn text(&self) -> String {
        self.text()
    }

    fn search_text(&self) -> String {
        self.search_text()
    }

    fn last_lines(&self, lines: usize) -> String {
        self.last_lines(lines)
    }

    fn at_prompt(&self) -> bool {
        self.at_prompt()
    }

    fn content(&self, row: u16, column: u16) -> Option<Content> {
        self.content(row, column)
    }

    fn memory(&self) -> u64 {
        self.memory()
    }

    fn scrollbar(&self) -> Scrollbar {
        self.scrollbar()
    }

    fn anchor(&self, at: Place) -> Option<Anchor> {
        self.anchor(at)
    }

    fn place(&self, anchor: &Anchor) -> Option<Place> {
        anchor.place()
    }

    fn select_between(&mut self, between: Option<(Place, Place)>, selecting: Selecting) {
        self.select_between(between, selecting);
    }

    fn word(&self, at: Place) -> Option<(Place, Place)> {
        self.word(at)
    }

    fn line(&self, at: Place) -> Option<(Place, Place)> {
        self.line(at)
    }

    fn everything(&self) -> Option<(Place, Place)> {
        self.everything()
    }

    fn matches(&self, needle: &str, case: bool) -> Vec<(Place, Place)> {
        self.matches(needle, case)
    }
}

impl View<Core> for Render {
    fn frame(&mut self, engine: &Core, into: &mut Frame, full: bool) -> bool {
        self.frame(engine, into, full)
    }

    fn scroll(&self) -> Scrollbar {
        self.scroll()
    }
}
