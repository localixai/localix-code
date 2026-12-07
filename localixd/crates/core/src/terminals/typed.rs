//! What a person did, as `_ai.localix/terminals/input` says it, made into the bytes the program
//! reads, as the program asked (its keyboard modes, its cursor keys, bracketed paste, its mouse
//! reports, focus reports): the engine encodes them, so a client sends the key it saw and never a
//! program's escape sequences. The pointer is said in cells; the engine reads it in a view's
//! pixels, so a cell is given a size of its own here ([`CELL`]) and the pointer put at its middle.

use localixd_contracts::ext::terminal_input::{
    KeyText, TerminalInput, TerminalMods, TerminalMouseAction, TerminalMouseButton,
};
use localixd_vt::{
    Button, Engine, Geometry, Ghostty, Key, KeyAction, KeyCode, Mods, Mouse, MouseAction,
    OptionMeta,
};

/// The size in pixels a cell is given for the engine's pointer: any size reads the same cells.
const CELL: (u32, u32) = (8, 16);

/// What a call's events do: the bytes the program reads, in order; the rows the view is moved
/// by (a wheel the program does not take, negative toward history); whether any was typing
/// (text, a key, a paste), which brings the view back to the screen; the last focus event, if
/// any (whether the client's view of it has the keyboard now).
#[derive(Debug, Default)]
pub(super) struct Typed {
    pub(super) bytes: Vec<u8>,
    pub(super) scroll: isize,
    pub(super) typing: bool,
    pub(super) focus: Option<bool>,
}

/// What `events` do to the program of `screen`, in order; `held` is whether a pointer's button
/// is down for the program, kept from one call to the next.
pub(super) fn typed(screen: &mut Ghostty, events: &[TerminalInput], held: &mut bool) -> Typed {
    let mut out = Typed::default();
    for event in events {
        match event {
            TerminalInput::Text { text } => {
                out.typing = true;
                out.bytes.extend_from_slice(text.as_str().as_bytes());
            }
            TerminalInput::Paste { text } => {
                out.typing = true;
                out.bytes.extend(screen.paste_bytes(text.as_str()));
            }
            TerminalInput::Key {
                code,
                text,
                mods,
                option_meta,
            } => {
                out.typing = true;
                let key = key(code.as_str(), text.as_ref().map(KeyText::as_str), *mods);
                let meta = match option_meta {
                    Some(true) => OptionMeta::Both,
                    Some(false) | None => OptionMeta::Off,
                };
                out.bytes.extend(screen.encode_key(&key, meta));
            }
            TerminalInput::Mouse {
                action,
                button,
                x,
                y,
                mods,
            } => {
                let mouse = pointer(screen, (x.get(), y.get()), *mods);
                if taken(screen, &mouse) {
                    let action = match action {
                        TerminalMouseAction::Press => MouseAction::Press,
                        TerminalMouseAction::Release => MouseAction::Release,
                        TerminalMouseAction::Move => MouseAction::Motion,
                    };
                    *held = match action {
                        MouseAction::Press => true,
                        MouseAction::Release => false,
                        MouseAction::Motion => *held,
                    };
                    let button = button.map(|button| match button {
                        TerminalMouseButton::Left => Button::Left,
                        TerminalMouseButton::Middle => Button::Middle,
                        TerminalMouseButton::Right => Button::Right,
                    });
                    let event = Mouse {
                        button,
                        action,
                        ..mouse
                    };
                    out.bytes
                        .extend(screen.encode_mouse(&event, &geometry(screen), *held));
                }
            }
            TerminalInput::Wheel { by, x, y, mods } => {
                let by = isize::try_from(i64::from(*by)).unwrap_or(0);
                let mouse = pointer(screen, (x.get(), y.get()), *mods);
                wheel(screen, &mouse, by, &mut out);
            }
            TerminalInput::Focus { on } => {
                out.focus = Some(*on);
                out.bytes.extend(screen.focus_report(*on));
            }
        }
    }
    out
}

/// The wheel turned `by` rows (negative toward history): wheel presses to a program that takes
/// the mouse, arrow keys to a full-screen one that asked for them, else the view moved.
fn wheel(screen: &mut Ghostty, mouse: &Mouse, by: isize, out: &mut Typed) {
    let up = by < 0;
    let times = by.unsigned_abs();
    if taken(screen, mouse) {
        let button = if up {
            Button::WheelUp
        } else {
            Button::WheelDown
        };
        let press = Mouse {
            button: Some(button),
            action: MouseAction::Press,
            ..*mouse
        };
        let once = screen.encode_mouse(&press, &geometry(screen), false);
        out.bytes.extend(once.repeat(times));
    } else if screen.alternate() && screen.alternate_scroll() {
        let code = if up {
            KeyCode::ArrowUp
        } else {
            KeyCode::ArrowDown
        };
        let arrow = Key {
            code,
            ..Key::default()
        };
        out.bytes
            .extend(screen.encode_key(&arrow, OptionMeta::Off).repeat(times));
    } else {
        out.scroll = out.scroll.saturating_add(by);
    }
}

/// Whether the program takes `mouse`: it asked for the mouse, and Alt is not held (Alt keeps the
/// pointer the person's, as at a terminal).
fn taken(screen: &Ghostty, mouse: &Mouse) -> bool {
    screen.mouse_tracking() && !mouse.mods.has(Mods::ALT)
}

/// The engine's view of the screen: every cell [`CELL`] pixels, no padding.
fn geometry(screen: &Ghostty) -> Geometry {
    let (rows, columns) = screen.size();
    Geometry {
        width: u32::from(columns).saturating_mul(CELL.0),
        height: u32::from(rows).saturating_mul(CELL.1),
        cell_width: CELL.0,
        cell_height: CELL.1,
        ..Geometry::default()
    }
}

/// The pointer at the middle of cell `(x, y)`, held within the screen, with `mods` held.
fn pointer(screen: &Ghostty, (x, y): (u64, u64), mods: Option<TerminalMods>) -> Mouse {
    let (rows, columns) = screen.size();
    let middle = |at: u64, most: u16, size: u32| {
        let at = u32::try_from(at.min(u64::from(most.saturating_sub(1)))).unwrap_or(0);
        #[expect(
            clippy::cast_precision_loss,
            reason = "a pixel of a screen of at most 1000 cells of 16, exact in an f32"
        )]
        let px = (at.saturating_mul(size).saturating_add(size / 2)) as f32;
        px
    };
    Mouse {
        x: middle(x, columns, CELL.0),
        y: middle(y, rows, CELL.1),
        mods: Mods(held_mods(mods)),
        ..Mouse::default()
    }
}

/// The engine's modifier bits for those the wire says are held.
fn held_mods(mods: Option<TerminalMods>) -> u16 {
    let mods = mods.unwrap_or_default();
    [
        (mods.shift, Mods::SHIFT),
        (mods.ctrl, Mods::CTRL),
        (mods.alt, Mods::ALT),
        (mods.meta, Mods::SUPER),
    ]
    .into_iter()
    .filter(|(on, _)| *on)
    .fold(0, |bits, (_, bit)| bits | bit)
}

/// A key pressed: the key by its W3C `code`, the text it makes with the layout and the modifiers
/// held (shift taken by the layout when it made text), and the character it makes alone.
fn key(code: &str, text: Option<&str>, mods: Option<TerminalMods>) -> Key {
    let code = KeyCode::from_w3c(code);
    let shift = mods.unwrap_or_default().shift;
    let text = text.unwrap_or_default().to_owned();
    let consumed = if shift && !text.is_empty() {
        Mods::SHIFT
    } else {
        0
    };
    let unshifted = if let KeyCode::Letter(letter) = code {
        Some(char::from(letter))
    } else if let KeyCode::Digit(digit) = code {
        char::from_digit(u32::from(digit), 10)
    } else {
        (code == KeyCode::Space).then_some(' ')
    };
    Key {
        code,
        action: KeyAction::Press,
        mods: Mods(held_mods(mods)),
        consumed: Mods(consumed),
        text,
        unshifted,
        composing: false,
    }
}
