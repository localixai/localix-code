//! A terminal's screen, layer 1 and sans-IO (AGENTS.md R2, P1): a program's output in, the screen
//! it draws out as frames of cells, and what a person does (a key, the pointer, a paste) out as the
//! bytes the program reads, encoded as it asked. One terminal is one [`Engine`]; the daemon keeps
//! one per terminal it runs, so every client that attaches sees the same screen, and a client only
//! draws a [`Frame`].
//!
//! - `frame`: what a terminal shows and is told, as plain data, the only types a client sees.
//! - [`Engine`] and [`View`]: the port, what is asked of a terminal's screen, in those types alone.
//! - [`Ghostty`]: the engine behind it, libghostty-vt linked statically, in `ghostty.rs` and its
//!   folder: the one module of the workspace that may use `unsafe` (P5), and the only one that
//!   names the library. Its types never leave it.
//!
//! Every moment it needs (how long a program has held a frame back) is given by the caller, as
//! every input of a pure crate is (P1).

mod frame;
#[expect(
    unsafe_code,
    reason = "the terminal library is C, reached through its raw bindings (AGENTS.md P5)"
)]
mod ghostty;
mod port;

pub use frame::{
    Button, Cell, CellPixels, Color, Colors, Content, Count, Cursor, Edge, FindStep, Flags, Frame,
    Geometry, Key, KeyAction, KeyCode, Link, Mods, Mouse, MouseAction, Needs, Notice, OptionMeta,
    Palette, Place, Rgb, Routed, Row, RowId, SAID_MOST, Said, ScrollTo, Scrollbar, Selecting,
    Shape, Span, Status, StatusState, Step, Style, Underline, WORDS_MOST, Wide, words,
};
pub use port::{Engine, Refused, View};

/// The engine the daemon runs: libghostty-vt behind the port. The one name that changes for
/// another engine.
pub type Ghostty = ghostty::Core;

/// The terminal type a terminal's programs are told they run in (`TERM`), which the core also
/// answers as when a program asks its name (XTGETTCAP `TN`).
pub const TERM: &str = "xterm-256color";

/// The terminal's name a terminal's programs are told (`TERM_PROGRAM`), and its version
/// (`TERM_PROGRAM_VERSION`): what the core answers a program that asks (XTVERSION), together.
pub const PROGRAM: &str = "localix-code";
/// The terminal's version, as [`PROGRAM`]'s.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
