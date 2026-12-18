//! What a terminal shows and what it is told, as plain data: a frame of rows of cells with their
//! styles and colours, the cursor, the selection and the matches of a find, and the events a view
//! sends back (`frame/input.rs`). A client draws a terminal from this alone: the library's own
//! types never leave the adapter (`ghostty.rs`, AGENTS.md P5).

mod code;
mod input;
mod place;
mod said;

pub use input::{
    Button, Count, Edge, FindStep, Geometry, Key, KeyAction, KeyCode, Mods, Mouse, MouseAction,
    OptionMeta, Routed, ScrollTo,
};
pub use place::{Place, Selecting};
pub use said::{Needs, Notice, SAID_MOST, Said, Status, StatusState, Step, WORDS_MOST, words};

/// A colour, 8 bits a channel.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub struct Rgb {
    /// Red.
    pub r: u8,
    /// Green.
    pub g: u8,
    /// Blue.
    pub b: u8,
}

impl Rgb {
    /// The colour written `0xrrggbb`.
    #[must_use]
    pub const fn hex(value: u32) -> Self {
        let [_, r, g, b] = value.to_be_bytes();
        Self { r, g, b }
    }
}

/// A cell's text or underline colour as the program set it: the terminal's own, an entry of the
/// palette (so a bold one can be drawn bright), or a colour of its own.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub enum Color {
    /// The terminal's own text colour.
    #[default]
    Default,
    /// An entry of the 256-colour palette.
    Palette(u8),
    /// A colour the program gave.
    Rgb(Rgb),
}

/// How a cell is underlined (SGR 4 and its kinds).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub enum Underline {
    /// Not underlined.
    #[default]
    None,
    /// One straight line.
    Single,
    /// Two straight lines.
    Double,
    /// A wavy line.
    Curly,
    /// A dotted line.
    Dotted,
    /// A dashed line.
    Dashed,
}

/// A cell's on/off attributes, a bit each.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub struct Flags(pub u8);

impl Flags {
    /// Bold (SGR 1).
    pub const BOLD: u8 = 1 << 0;
    /// Italic (SGR 3).
    pub const ITALIC: u8 = 1 << 1;
    /// Faint (SGR 2).
    pub const FAINT: u8 = 1 << 2;
    /// Blinking (SGR 5).
    pub const BLINK: u8 = 1 << 3;
    /// Text and ground swapped (SGR 7).
    pub const INVERSE: u8 = 1 << 4;
    /// Not drawn (SGR 8).
    pub const INVISIBLE: u8 = 1 << 5;
    /// Struck through (SGR 9).
    pub const STRIKE: u8 = 1 << 6;
    /// A line over (SGR 53).
    pub const OVERLINE: u8 = 1 << 7;

    /// Whether `flag` is set.
    #[must_use]
    pub const fn has(self, flag: u8) -> bool {
        self.0 & flag != 0
    }
}

/// How a cell is drawn: its text colour, its ground (none: the terminal's, which is clear), its
/// attributes and its underline.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub struct Style {
    /// The text's colour.
    pub fg: Color,
    /// The ground's colour; none: the terminal's.
    pub bg: Option<Rgb>,
    /// The palette entry the ground was chosen by, when the program named one (SGR 40-47,
    /// 100-107, 48;5), so a client can draw it in its own theme.
    pub bg_index: Option<u8>,
    /// Its attributes.
    pub flags: Flags,
    /// How it is underlined.
    pub underline: Underline,
    /// The underline's colour.
    pub underline_color: Color,
}

/// How wide a cell's character is: one column, the first of two, the second of two (drawn by the
/// first), or the empty last column of a row whose wide character went on to the next.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub enum Wide {
    /// One column.
    #[default]
    Narrow,
    /// The first column of two.
    Wide,
    /// The second column of two, drawn by the first.
    Tail,
    /// The empty last column of a row whose wide character went on to the next.
    Head,
}

/// One cell: where its text is in its row's `text`, how wide it is, and its style.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub struct Cell {
    /// Where its text starts in its row's `text`, in bytes.
    pub from: u32,
    /// How many bytes its text has; zero for a blank cell.
    pub len: u16,
    /// How wide its character is.
    pub wide: Wide,
    /// How it is drawn.
    pub style: Style,
}

/// A row's id: it stays with the row as the view scrolls and is never used again, so what was
/// drawn of a row can be kept by it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct RowId(pub u128);

/// One row in view. A clean row of a partial frame says only its id and place; a dirty one, and
/// every row of a full frame, has its cells too.
#[derive(Debug, Clone, Default, PartialEq, Eq, Hash)]
pub struct Row {
    /// Its id, which stays with it as the view scrolls.
    pub id: RowId,
    /// Its place in view, from 0 at the top.
    pub y: u16,
    /// It changed since the frame before: its cells are given.
    pub dirty: bool,
    /// It goes on to the next row (the line wrapped there).
    pub wrapped: bool,
    /// Every cell's text, one after the other.
    pub text: String,
    /// Its cells, column by column; empty for a clean row of a partial frame.
    pub cells: Vec<Cell>,
    /// The columns selected, first and last, both in.
    pub selected: Option<(u16, u16)>,
}

impl Row {
    /// What `cell` shows: nothing for a blank one.
    #[must_use]
    pub fn text_of(&self, cell: &Cell) -> &str {
        let from = cell.from as usize;
        self.text
            .get(from..from.saturating_add(usize::from(cell.len)))
            .unwrap_or("")
    }
}

/// The cursor's look, as the program asked for it (DECSCUSR).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub enum Shape {
    /// A filled block.
    #[default]
    Block,
    /// A thin bar before the cell.
    Bar,
    /// A line under the cell.
    Underline,
    /// An empty block: the terminal is not focused.
    Hollow,
}

/// Where the cursor is in view (none when it is out of view or hidden), and how it looks.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub struct Cursor {
    /// Column and row, from 0.
    pub at: Option<(u16, u16)>,
    /// Its look.
    pub shape: Shape,
    /// It blinks.
    pub blinking: bool,
    /// It stands on the second half of a wide character.
    pub wide_tail: bool,
}

/// The terminal's colours as the frame is drawn with them: the theme it was given, and what a
/// program set over it.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Colors {
    /// The text's.
    pub foreground: Rgb,
    /// The ground's.
    pub background: Rgb,
    /// The cursor's own colour, when one was set.
    pub cursor: Option<Rgb>,
    /// The 256 colours programs name.
    pub palette: [Rgb; 256],
}

impl Default for Colors {
    fn default() -> Self {
        Self {
            foreground: Rgb::default(),
            background: Rgb::default(),
            cursor: None,
            palette: [Rgb::default(); 256],
        }
    }
}

/// The colours a terminal is given (the window's theme): its text, ground and cursor, and the
/// sixteen colours programs name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Palette {
    /// The text's.
    pub foreground: Rgb,
    /// The ground's.
    pub background: Rgb,
    /// The cursor's.
    pub cursor: Rgb,
    /// The sixteen colours programs name.
    pub ansi: [Rgb; 16],
}

/// How much there is to scroll: all rows, the first in view, and how many are in view.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub struct Scrollbar {
    /// Every row, history and screen.
    pub total: u64,
    /// The first row in view.
    pub offset: u64,
    /// How many rows are in view.
    pub len: u64,
}

/// Columns `from` to `to` (both in) of the row at `y` in view: a match of a find.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub struct Span {
    /// The row in view.
    pub y: u16,
    /// The first column.
    pub from: u16,
    /// The last column, in.
    pub to: u16,
}

/// What a cell links to, and every stretch of the rows in view the link covers: an address a
/// program gave its text (OSC 8), or one written in the line it is part of.
#[derive(Debug, Clone, Default, PartialEq, Eq, Hash)]
pub struct Link {
    /// Where it goes.
    pub uri: String,
    /// What of the rows in view it covers.
    pub spans: Vec<Span>,
}

/// What a view draws: the grid's size, whether every row is new, the rows in view, and what lies
/// over them.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Frame {
    /// Columns of the grid.
    pub columns: u16,
    /// Rows of the grid.
    pub lines: u16,
    /// Every row has its cells: draw them all.
    pub full: bool,
    /// The rows in view, top to bottom.
    pub rows: Vec<Row>,
    /// The cursor.
    pub cursor: Cursor,
    /// The colours it is drawn with.
    pub colors: Colors,
    /// How much there is to scroll.
    pub scroll: Scrollbar,
    /// A program draws on the other screen (a full-screen one).
    pub alternate: bool,
    /// The program takes the mouse: a click is its, unless Option is held.
    pub mouse_taken: bool,
    /// The matches of a find in view, and the one it is at.
    pub matches: Vec<Span>,
    /// The match the find is at.
    pub current: Option<Span>,
    /// Where the find is: the current match counted from the top from 1 (0 for none), and how
    /// many there are; none without a find. The view's own, which the terminal never fills.
    pub found: Option<(u64, u64)>,
    /// The link the pointer is on with Command held, underlined: the view's own, which the
    /// terminal never fills.
    pub link: Vec<Span>,
    /// How the program ended, once it has ("(the program exited with 0)"): the view says so
    /// under what it left.
    pub ended: Option<String>,
    /// What the view offers the person beside the shell's prompt, as dim words a click takes:
    /// an agent's session to go on with, after the app opened again. The view's own, which the
    /// terminal never fills.
    pub offer: Option<String>,
}

/// A cell's size in the screen's pixels, as the view draws it: what a program that asks the
/// terminal's size in pixels is told. Zero where no view has drawn the terminal.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub struct CellPixels {
    /// Its width.
    pub width: u32,
    /// Its height.
    pub height: u32,
}

/// What a cell holds, as the shell's marks divide the screen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Content {
    /// The shell's prompt.
    Prompt,
    /// What the person typed at it.
    Input,
    /// What a command wrote.
    Output,
}
