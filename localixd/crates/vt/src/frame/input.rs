//! What a view tells a terminal, as plain data: a key by its place on the keyboard (the W3C
//! `code` names) with its modifiers and the side each was pressed on, a pointer event in the
//! view's pixels with the geometry to read it by, and where to scroll the view.

/// Modifiers held, and for each the side it was pressed on.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub struct Mods(pub u16);

impl Mods {
    /// Shift.
    pub const SHIFT: u16 = 1 << 0;
    /// Control.
    pub const CTRL: u16 = 1 << 1;
    /// Option (Alt).
    pub const ALT: u16 = 1 << 2;
    /// Command on a Mac.
    pub const SUPER: u16 = 1 << 3;
    /// Caps Lock is on.
    pub const CAPS_LOCK: u16 = 1 << 4;
    /// Num Lock is on.
    pub const NUM_LOCK: u16 = 1 << 5;
    /// The right one of each, when its modifier is held.
    pub const SHIFT_RIGHT: u16 = 1 << 6;
    /// The right Control.
    pub const CTRL_RIGHT: u16 = 1 << 7;
    /// The right Option.
    pub const ALT_RIGHT: u16 = 1 << 8;
    /// The right Command.
    pub const SUPER_RIGHT: u16 = 1 << 9;

    /// Whether every bit of `mods` is held.
    #[must_use]
    pub const fn has(self, mods: u16) -> bool {
        self.0 & mods == mods
    }
}

/// A key by its place on the keyboard, whatever the layout prints on it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub enum KeyCode {
    /// A key with no place known.
    #[default]
    Unidentified,
    /// `a` to `z`.
    Letter(u8),
    /// `0` to `9` of the main block.
    Digit(u8),
    /// F1 to F25.
    F(u8),
    /// `0` to `9` of the keypad.
    Numpad(u8),
    /// `` ` ``.
    Backquote,
    /// `\`.
    Backslash,
    /// `[`.
    BracketLeft,
    /// `]`.
    BracketRight,
    /// `,`.
    Comma,
    /// `=`.
    Equal,
    /// `-`.
    Minus,
    /// `.`.
    Period,
    /// `'`.
    Quote,
    /// `;`.
    Semicolon,
    /// `/`.
    Slash,
    /// The key beside the left Shift on ISO keyboards.
    IntlBackslash,
    /// Backspace.
    Backspace,
    /// Tab.
    Tab,
    /// Return.
    Enter,
    /// The space bar.
    Space,
    /// Esc.
    Escape,
    /// Forward delete.
    Delete,
    /// Insert.
    Insert,
    /// Home.
    Home,
    /// End.
    End,
    /// Page up.
    PageUp,
    /// Page down.
    PageDown,
    /// Up.
    ArrowUp,
    /// Down.
    ArrowDown,
    /// Left.
    ArrowLeft,
    /// Right.
    ArrowRight,
    /// The keypad's `+`.
    NumpadAdd,
    /// The keypad's `-`.
    NumpadSubtract,
    /// The keypad's `*`.
    NumpadMultiply,
    /// The keypad's `/`.
    NumpadDivide,
    /// The keypad's `.`.
    NumpadDecimal,
    /// The keypad's Enter.
    NumpadEnter,
    /// The keypad's `=`.
    NumpadEqual,
    /// Caps Lock.
    CapsLock,
    /// The left Shift.
    ShiftLeft,
    /// The right Shift.
    ShiftRight,
    /// The left Control.
    ControlLeft,
    /// The right Control.
    ControlRight,
    /// The left Option (Alt).
    AltLeft,
    /// The right Option (Alt).
    AltRight,
    /// The left Command.
    MetaLeft,
    /// The right Command.
    MetaRight,
    /// The menu key.
    ContextMenu,
}

/// Which Option key is Alt (Meta) for a terminal: with it, Option and a key send ESC and the
/// key; the other types what the layout prints with Option.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub enum OptionMeta {
    /// Neither: both type what the layout prints.
    #[default]
    Off,
    /// The left one.
    Left,
    /// The right one.
    Right,
    /// Both.
    Both,
}

impl OptionMeta {
    /// Whether the Option (Alt) held in `mods` is the one that is Meta: the right one when its
    /// side's bit says so, else the left.
    #[must_use]
    pub const fn is_meta(self, mods: Mods) -> bool {
        match self {
            Self::Off => false,
            Self::Both => true,
            Self::Left => !mods.has(Mods::ALT_RIGHT),
            Self::Right => mods.has(Mods::ALT_RIGHT),
        }
    }
}

/// What was done with a key.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub enum KeyAction {
    /// Pressed.
    #[default]
    Press,
    /// Held, repeating.
    Repeat,
    /// Let go of.
    Release,
}

/// A key event: which key, what was done with it, the modifiers held (and those the layout used
/// to make its text), the text it makes, and the character the key makes with no modifier.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Key {
    /// The key.
    pub code: KeyCode,
    /// What was done with it.
    pub action: KeyAction,
    /// The modifiers held.
    pub mods: Mods,
    /// The modifiers the layout used to make `text`.
    pub consumed: Mods,
    /// The text it makes, as the layout makes it; empty for none.
    pub text: String,
    /// The character the key makes with no modifier.
    pub unshifted: Option<char>,
    /// An input method is composing with it.
    pub composing: bool,
}

/// A pointer's button, or a direction of its wheel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Button {
    /// The main button.
    Left,
    /// The second button.
    Right,
    /// The middle button.
    Middle,
    /// The wheel's four directions, as programs are told them: up, down, left, right.
    WheelUp,
    /// The wheel, down.
    WheelDown,
    /// The wheel, left.
    WheelLeft,
    /// The wheel, right.
    WheelRight,
}

/// What was done with the pointer.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub enum MouseAction {
    /// A button pressed.
    #[default]
    Press,
    /// A button let go of.
    Release,
    /// Moved.
    Motion,
}

/// A pointer event: where in the view (pixels from its top left), which button, what was done
/// and the modifiers held.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Mouse {
    /// Pixels from the view's left.
    pub x: f32,
    /// Pixels from the view's top.
    pub y: f32,
    /// The button; none for a move with none held.
    pub button: Option<Button>,
    /// What was done.
    pub action: MouseAction,
    /// The modifiers held.
    pub mods: Mods,
}

/// The view's size and its cells' in pixels, and the gutter around the grid.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub struct Geometry {
    /// The view's width.
    pub width: u32,
    /// The view's height.
    pub height: u32,
    /// A cell's width.
    pub cell_width: u32,
    /// A cell's height.
    pub cell_height: u32,
    /// The gutter above the grid.
    pub pad_top: u32,
    /// The gutter below the grid.
    pub pad_bottom: u32,
    /// The gutter left of the grid.
    pub pad_left: u32,
    /// The gutter right of the grid.
    pub pad_right: u32,
}

/// Where to scroll the view.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ScrollTo {
    /// The screen.
    Bottom,
    /// The row of history at the top of the view, from 0.
    Row(u64),
}
