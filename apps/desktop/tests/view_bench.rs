//! The terminal canvas measured on macOS, without a window, against the bar its plan sets: a
//! 200 by 60 terminal at 2× in the default font (the system's monospace at 13 points) and in
//! Menlo; a full frame (every row laid out and drawn by Core Text) at most 6 ms, a frame of a
//! line of output (`seq`) and a frame of history scrolled by the wheel at least 55 a second; and
//! what 1, 8 and 16 views' row images take. The terminal itself is localixd's, measured by its
//! own benches: the frames here are built as its client hands them to a view, all 60 rows
//! written (code in colour, lines that wrap). Run with `cargo test --release --test view_bench --
//! --ignored --nocapture`; the figures go in the plan's item.

#![cfg(target_os = "macos")]
// Clippy 1.100 reads a test crate's helpers as test code, where clippy.toml lets a test unwrap,
// panic and print; clippy before it reads only a `#[test]` function so. An `expect` of these
// holds under one and fails under the other, so they are allowed.
#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::print_stdout,
    reason = "test code: a panic fails the test; a measurement prints its figures"
)]

use std::time::{Duration, Instant};

use localix_code::browser::{TermLook, TermPainter};
use localix_code::surface::{
    Cell, Color, Colors, Flags, Frame, Row, RowId, Scrollbar, Style, Wide,
};

const COLUMNS: u16 = 200;
const ROWS: u16 = 60;
const HISTORY: u64 = 20_000;

/// The colours `look` gives a terminal, as a frame carries them.
fn colors(look: &TermLook) -> Colors {
    let palette = look.palette();
    let mut colors = Colors {
        foreground: palette.foreground,
        background: palette.background,
        cursor: Some(palette.cursor),
        ..Colors::default()
    };
    colors.palette[..16].copy_from_slice(&palette.ansi);
    colors
}

/// Row `at` of the history, as a program writes it: each line is code in one of seven colours
/// (every third bold), then plain arrows to 260 characters or more, so it wraps once, a full row
/// and then the rest of it; the cells past the end of a line are blank.
fn row(at: u64, y: u16, dirty: bool) -> Row {
    let mut row = Row {
        id: RowId(u128::from(at) + 1),
        y,
        dirty,
        wrapped: at.is_multiple_of(2),
        ..Row::default()
    };
    if !dirty {
        return row;
    }
    let line = at / 2;
    let code = format!("{line:>6} fn draw(row: &Row) -> Paint {{ let x = 0x{line:04x}; }} ");
    let mut text = code.clone();
    while text.len() < 260 {
        text.push_str(" -> != == <= >= ");
    }
    let columns = usize::from(COLUMNS);
    let (text, coloured): (String, usize) = match at.is_multiple_of(2) {
        true => (text.chars().take(columns).collect(), code.len()),
        false => (text.chars().skip(columns).take(columns).collect(), 0),
    };
    let style = Style {
        fg: Color::Palette(u8::try_from(1 + line % 7).unwrap()),
        flags: Flags(if line.is_multiple_of(3) {
            Flags::BOLD
        } else {
            0
        }),
        ..Style::default()
    };
    let written = u16::try_from(text.len()).unwrap();
    row.cells = (0..COLUMNS)
        .map(|x| Cell {
            from: u32::from(x.min(written)),
            len: u16::from(x < written),
            wide: Wide::Narrow,
            style: if usize::from(x) < coloured {
                style
            } else {
                Style::default()
            },
        })
        .collect();
    row.text = text;
    row
}

/// The view with `top` as its first line of history: every row with its cells when `full`, else
/// only the rows `fresh` says were not in view before.
fn frame(colors: &Colors, top: u64, full: bool, fresh: impl Fn(u16) -> bool) -> Frame {
    Frame {
        columns: COLUMNS,
        lines: ROWS,
        full,
        rows: (0..ROWS)
            .map(|y| row(top + u64::from(y), y, full || fresh(y)))
            .collect(),
        colors: colors.clone(),
        scroll: Scrollbar {
            total: HISTORY,
            offset: top,
            len: u64::from(ROWS),
        },
        ..Frame::default()
    }
}

fn per(total: Duration, n: u32) -> f64 {
    total.as_secs_f64() * 1000.0 / f64::from(n)
}

fn measure(look: &TermLook) {
    let colors = colors(look);
    let mut painter = TermPainter::new(look).unwrap();
    let bottom = HISTORY - u64::from(ROWS);
    // Full frames: every row laid out and drawn.
    let n = 40;
    let mut drawn = Duration::ZERO;
    for _ in 0..n {
        let full = frame(&colors, bottom, true, |_| true);
        painter.forget();
        let started = Instant::now();
        let painted = painter.paint(&full);
        drawn += started.elapsed();
        assert!(painted.drawn > 0);
    }
    println!("{}: full frame {:.2} ms", look.font, per(drawn, n));
    // A line of output a frame, as `seq` prints: every row moves up, the last one is new.
    let n = 300;
    let started = Instant::now();
    let mut redrawn = 0;
    for line in 0..n {
        let top = bottom + u64::from(line) + 1;
        redrawn += painter
            .paint(&frame(&colors, top, false, |y| y == ROWS - 1))
            .drawn;
    }
    let seq = per(started.elapsed(), n);
    println!(
        "  seq: {seq:.2} ms a frame ({:.0} a second), {:.1} rows drawn a frame",
        1000.0 / seq,
        redrawn as f64 / f64::from(n)
    );
    // The wheel through history, a row a frame: every row moves down, the first one is new.
    let started = Instant::now();
    let mut redrawn = 0;
    for line in 0..n {
        let top = bottom - u64::from(line) - 1;
        redrawn += painter.paint(&frame(&colors, top, false, |y| y == 0)).drawn;
    }
    let wheel = per(started.elapsed(), n);
    println!(
        "  wheel: {wheel:.2} ms a frame ({:.0} a second), {:.1} rows drawn a frame",
        1000.0 / wheel,
        redrawn as f64 / f64::from(n)
    );
    println!(
        "  one view's row images: {:.1} MB",
        painter.bytes() as f64 / 1e6
    );
    assert!(
        per(drawn, 40) <= 6.0 && seq <= 1000.0 / 55.0 && wheel <= 1000.0 / 55.0,
        "under the bar"
    );
}

#[test]
#[ignore = "a measure: run it on purpose, in release"]
fn the_canvas_is_fast_enough() {
    measure(&TermLook::new(true, 2.0));
    measure(&TermLook {
        font: "Menlo".into(),
        ..TermLook::new(true, 2.0)
    });
}

#[test]
#[ignore = "a measure: run it on purpose, in release"]
fn what_views_take() {
    let look = TermLook::new(true, 2.0);
    let colors = colors(&look);
    let full = frame(&colors, HISTORY - u64::from(ROWS), true, |_| true);
    let mut views = vec![];
    for count in [1usize, 8, 16] {
        while views.len() < count {
            let mut painter = TermPainter::new(&look).unwrap();
            painter.paint(&full);
            views.push(painter);
        }
        let images: usize = views.iter().map(TermPainter::bytes).sum();
        println!(
            "{count} views of 200x60 at 2x: row images {:.1} MB",
            images as f64 / 1e6
        );
    }
}
