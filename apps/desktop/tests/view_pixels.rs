//! The terminal canvas on macOS, drawn without a window and held to pictures kept beside the
//! tests (`tests/fixtures/view/macos/*.png`): recordings of real sessions (boxes, wide
//! characters, a full-screen program, a pager's colours) at 2× in the default font, dark and
//! light, each within 0.5% of its pixels and a colour difference of 3 (CIE76) of the one kept;
//! and the terminal's own ground left clear, so the window's glass shows through.
//! `LOCALIX_CODE_BLESS=1` writes the pictures anew, to be looked at before they are kept.
//!
//! Every frame drawn is one localixd sent for that output, played from its recording
//! (`tests/fixtures/terminal/daemon/*.jsonl`); `LOCALIX_CODE_RECORD_DAEMON=<localixd>` records
//! this test's own outputs anew from a real `serve` (`support/played.rs`).

#![cfg(target_os = "macos")]
// Clippy 1.100 reads a test crate's helpers as test code, where clippy.toml lets a test unwrap,
// panic and print; clippy before it reads only a `#[test]` function so. An `expect` of these
// holds under one and fails under the other, so they are allowed.
#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a panic fails the test"
)]

#[path = "support/cast.rs"]
mod cast;
#[path = "support/colour.rs"]
mod colour;
#[path = "support/played.rs"]
mod played;
#[path = "support/png.rs"]
mod png;
#[path = "support/serve.rs"]
mod serve;

use std::fmt::Write as _;
use std::path::{Path, PathBuf};

use cast::{Cast, Event};
use colour::delta;
use localix_code::browser::{Picture, TermLook, term_picture};
use localix_code::surface::Frame;

fn fixture(dir: &str, name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures")
        .join(dir)
        .join(name)
}

/// What this test's own recordings hold: each one's name, what its program writes, and its
/// size in columns and rows. The texts drawn in colour (`coloured`) print on the middle of three
/// rows.
fn outputs() -> Vec<(&'static str, String, (u16, u16))> {
    let mut outputs = vec![
        ("styles", styled(), (72, 14)),
        (
            "ground",
            "hello \x1b[44m  \x1b[0m world\r\n".to_owned(),
            (20, 4),
        ),
    ];
    for (name, text) in EMOJI {
        outputs.push((name, format!("\r\n{text}"), (20, 3)));
    }
    for name in FULL_SCREEN {
        outputs.push(on_the_other_screen(name));
    }
    outputs
}

/// The full-screen programs drawn as the person sees them while they run.
const FULL_SCREEN: [&str; 2] = ["vim", "top"];

/// What program `name` wrote (`tests/fixtures/terminal/<name>.cast`) up to where it let the
/// other screen go, recorded as `<name>-screen`: localixd sends a frame of the screen as it
/// is when its output pauses, and the whole recording written at once leaves the screen as
/// the program left it.
fn on_the_other_screen(name: &'static str) -> (&'static str, String, (u16, u16)) {
    let cast = Cast::read(&fixture("terminal", &format!("{name}.cast")));
    let output: String = (cast.events.iter())
        .map(|(_, event)| match event {
            Event::Output(text) => text.as_str(),
            Event::Resize(..) => panic!("{name}: a recording that resizes"),
        })
        .collect();
    let shown = output
        .rsplit_once("\x1b[?1049l")
        .map_or(output.as_str(), |(before, _)| before);
    let recorded = match name {
        "vim" => "vim-screen",
        _ => "top-screen",
    };
    (recorded, shown.to_owned(), (cast.columns, cast.rows))
}

/// Three people apart, the same three joined into one family, and a flag of two letters.
const EMOJI: [(&str, &str); 3] = [
    ("emoji-apart", "👨👩👧"),
    ("emoji-family", "👨\u{200d}👩\u{200d}👧"),
    ("emoji-flag", "🇯🇵"),
];

/// This test's recordings, made anew from a real `serve` once in a run where
/// `LOCALIX_CODE_RECORD_DAEMON` names a `localixd`.
fn recorded() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        if let Some(localixd) = std::env::var_os("LOCALIX_CODE_RECORD_DAEMON") {
            for (name, output, size) in outputs() {
                played::keep(name, &output, size, &[], Path::new(&localixd));
            }
        }
    });
}

/// The frame a recording leaves, in `look`'s colours; for a full-screen program, the last frame
/// it drew on the other screen (its `<name>-screen` recording).
fn played(name: &str, look: &TermLook) -> Frame {
    if FULL_SCREEN.contains(&name) {
        recorded();
        let recorded = format!("{name}-screen");
        let (frames, _) = played::kept(&recorded);
        let last = frames.iter().rposition(|frame| frame["alternate"] == true);
        let upto = last.unwrap_or_else(|| panic!("{name}: no frame of the other screen")) + 1;
        return played::played(&recorded, look, Some(upto));
    }
    played::played(name, look, None)
}

/// Every colour, attribute and line a program can set, ligatures, wide characters, boxes and a
/// line to find in.
fn styled() -> String {
    let mut out = String::new();
    for base in [30, 90] {
        for n in 0..8 {
            let _ = write!(out, "\x1b[{}m colour{} \x1b[0m", base + n, n);
        }
        out.push_str("\r\n");
    }
    for n in 0..8 {
        let _ = write!(out, "\x1b[{}m  {}  \x1b[0m", 40 + n, n);
    }
    out.push_str("\r\n");
    for n in (16..232).step_by(6) {
        let _ = write!(out, "\x1b[48;5;{n}m \x1b[0m");
    }
    out.push_str("\r\n");
    for n in 0..72 {
        let _ = write!(out, "\x1b[48;2;{};{};200m \x1b[0m", n * 3, 255 - n * 3);
    }
    out.push_str(
        "\r\n\x1b[1mbold\x1b[0m \x1b[3mitalic\x1b[0m \x1b[1;3mboth\x1b[0m \x1b[2mfaint\x1b[0m ",
    );
    out.push_str(
        "\x1b[7minverse\x1b[0m \x1b[9mstrike\x1b[0m \x1b[53mover\x1b[0m \x1b[8mhidden\x1b[0m\r\n",
    );
    out.push_str("\x1b[4msingle\x1b[0m \x1b[4:2mdouble\x1b[0m \x1b[4:3mcurly\x1b[0m ");
    out.push_str("\x1b[4:4mdotted\x1b[0m \x1b[4:5mdashed\x1b[0m \x1b[4;58;5;1mred line\x1b[0m\r\n");
    out.push_str("ligatures: -> => != === <= >= :: <!-- --> www\r\n");
    out.push_str("wide: 日本語 한국어 emoji 👍 ❤️\r\n");
    out.push_str("box: ┌──┬──┐\r\n     │  │  │\r\n     └──┴──┘\r\n");
    out.push_str("find the needle and the needle");
    out
}

/// `styled` as localixd drew it, a selection and the matches of a find marked on it.
fn styles(look: &TermLook) -> Frame {
    let mut frame = played::played("styles", look, None);
    frame.rows[12].selected = Some((0, 3));
    frame.matches = vec![
        localix_code::surface::Span {
            y: 12,
            from: 9,
            to: 14,
        },
        localix_code::surface::Span {
            y: 12,
            from: 24,
            to: 29,
        },
    ];
    frame.current = Some(frame.matches[1]);
    frame
}

/// `picture` held to the one kept as `name`, or kept anew under `LOCALIX_CODE_BLESS=1`.
fn holds(name: &str, picture: &Picture) {
    let path = fixture("view/macos", &format!("{name}.png"));
    let drawn = png::Pixels {
        width: picture.width,
        height: picture.height,
        rgba: picture.rgba.clone(),
    };
    if std::env::var_os("LOCALIX_CODE_BLESS").is_some() {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        png::write(&path, &drawn);
        return;
    }
    let kept = png::load(&path);
    assert_eq!(
        (kept.width, kept.height),
        (drawn.width, drawn.height),
        "{name}: its size"
    );
    let pixels = kept.rgba.len() / 4;
    let off = (kept
        .rgba
        .as_chunks::<4>()
        .0
        .iter()
        .zip(drawn.rgba.as_chunks::<4>().0.iter()))
    .filter(|(a, b)| delta(&a[..], &b[..]) > 3.0)
    .count();
    assert!(
        off * 200 <= pixels,
        "{name}: {off} of {pixels} pixels differ (LOCALIX_CODE_BLESS=1 to keep anew)"
    );
}

#[test]
fn recordings_draw_as_the_pictures_kept() {
    recorded();
    for (name, dark) in [
        ("boxes", true),
        ("boxes", false),
        ("wide", true),
        ("vim", true),
        ("top", true),
    ] {
        let look = TermLook::new(dark, 2.0);
        let picture = term_picture(&played(name, &look), &look).unwrap();
        let shade = if dark { "dark" } else { "light" };
        holds(&format!("{name}-{shade}"), &picture);
    }
}

#[test]
fn colours_attributes_lines_selection_and_matches_draw_as_kept() {
    recorded();
    for dark in [true, false] {
        // The light one as in a window not in use: the cursor an outline, the selection grey.
        let look = TermLook {
            active: dark,
            ..TermLook::new(dark, 2.0)
        };
        let picture = term_picture(&styles(&look), &look).unwrap();
        holds(if dark { "styles-dark" } else { "styles-light" }, &picture);
    }
}

#[test]
fn the_terminals_ground_is_left_clear() {
    recorded();
    let look = TermLook::new(true, 2.0);
    let picture = term_picture(&played::played("ground", &look, None), &look).unwrap();
    let alpha = |x: usize, y: usize| picture.rgba[(y * picture.width + x) * 4 + 3];
    // The gutter, a blank cell after the text, and the empty rows are clear.
    assert_eq!(alpha(4, 4), 0, "the gutter");
    assert_eq!(alpha(picture.width - 40, 30), 0, "a blank cell");
    assert_eq!(
        alpha(picture.width / 2, picture.height - 30),
        0,
        "an empty row"
    );
    // A ground the program set is painted, opaque.
    let cell = picture
        .rgba
        .as_chunks::<4>()
        .0
        .iter()
        .filter(|p| p[3] == 255 && p[2] > p[0])
        .count();
    assert!(cell > 0, "the blue ground is drawn");
    assert!(
        picture
            .rgba
            .as_chunks::<4>()
            .0
            .iter()
            .any(|p| p[3] == 255 && p[0] > 200),
        "the text is drawn"
    );
}

/// Where recording `name` (one of `EMOJI`, printed on the middle of three rows) draws in
/// colour: the leftmost and the rightmost of those pixels, the highest and the lowest, and the
/// picture's height.
fn coloured(name: &str) -> ([usize; 4], usize) {
    recorded();
    let look = TermLook::new(true, 2.0);
    let picture = term_picture(&played::played(name, &look, None), &look).unwrap();
    let mut box_ = [usize::MAX, 0, usize::MAX, 0];
    for (at, p) in picture.rgba.as_chunks::<4>().0.iter().enumerate() {
        let (most, least) = (p[0].max(p[1]).max(p[2]), p[0].min(p[1]).min(p[2]));
        if p[3] > 128 && most - least > 60 {
            let (x, y) = (at % picture.width, at / picture.width);
            box_ = [
                box_[0].min(x),
                box_[1].max(x),
                box_[2].min(y),
                box_[3].max(y),
            ];
        }
    }
    (box_, picture.height)
}

#[test]
fn an_emoji_sequence_is_one_glyph_across_its_cells_no_taller_than_its_row() {
    // Three people apart, and the same three joined into one family: the family is one
    // picture, in the two cells Unicode gives it, where the three apart begin.
    let (apart, height) = coloured("emoji-apart");
    let (family, _) = coloured("emoji-family");
    let width = |b: [usize; 4]| b[1] - b[0];
    assert!(
        width(family) * 2 < width(apart),
        "joined {family:?}, apart {apart:?}"
    );
    assert!(
        family[0].abs_diff(apart[0]) < width(apart) / 6 && width(family) <= width(apart) / 3 + 2,
        "{family:?} {apart:?}"
    );
    // The middle row of three: an emoji drawn no taller than its row keeps off the other two.
    let row = height / 3;
    for drawn in [apart, family] {
        assert!(drawn[3] - drawn[2] <= row, "{drawn:?} in rows of {row}");
    }
    // A flag of two letters is one glyph too, as wide as its two cells at most.
    let (flag, _) = coloured("emoji-flag");
    assert!(width(flag) <= width(apart) / 2, "{flag:?}");
}
