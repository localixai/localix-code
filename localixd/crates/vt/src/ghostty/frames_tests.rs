//! Tests of `frames`: while a program holds its frame back, the terminal shows the frame before,
//! to agents and to a view alike, and the new frame shows whole as the program lets go, however
//! its bytes were cut into reads; a resize, a second, or too many bytes let go of it; a begin
//! the core does not recognise holds nothing; a query inside a frame is answered as it ends; the
//! history cleared under a frame held leaves it held.

use super::super::{Core, Render};
use localixd_contracts::time::Now;

use super::{HOLD_MOST, KEPT_MOST};
use crate::frame::{CellPixels, Frame};

const BEGIN: &str = "\x1b[?2026h";
const RELEASE: &str = "\x1b[?2026l";

fn core(rows: u16, columns: u16) -> Core {
    match Core::new(rows, columns) {
        Ok(core) => core,
        Err(why) => panic!("a core of {rows}×{columns}: {why}"),
    }
}

/// The first row a view draws of `core` now.
fn drawn(render: &mut Render, core: &Core) -> String {
    let mut frame = Frame::default();
    assert!(render.frame(core, &mut frame, true));
    frame.rows.first().map_or_default(|row| row.text.clone())
}

/// `bytes` fed whole, and cut into reads at every place.
fn every_cut(bytes: &str) -> Vec<Vec<Vec<u8>>> {
    let bytes = bytes.as_bytes();
    let mut cuts = vec![vec![bytes.to_vec()]];
    for at in 1..bytes.len() {
        cuts.push(vec![bytes[..at].to_vec(), bytes[at..].to_vec()]);
    }
    cuts.push(bytes.iter().map(|byte| vec![*byte]).collect());
    cuts
}

#[test]
fn a_held_frame_shows_the_one_before_until_it_is_let_go_of_whole() {
    let mut core = core(5, 20);
    let mut render = Render::new().unwrap();
    core.feed(
        format!("ready{BEGIN}\x1b[H\x1b[2Jhalf a fr").as_bytes(),
        Now::default(),
    );
    assert!(core.synchronized());
    // Agents and the view read the frame before, its cursor where it was.
    assert_eq!((core.text(), core.cursor()), ("ready".to_string(), (1, 6)));
    assert_eq!(core.search_text(), "ready");
    assert_eq!(drawn(&mut render, &core), "ready");
    core.feed(b"ame", Now::default());
    assert_eq!(core.text(), "ready", "a frame spanning reads is still held");
    core.feed(RELEASE.as_bytes(), Now::default());
    assert!(!core.synchronized() && core.hold_due().is_none());
    assert_eq!(core.text(), "half a frame");
    assert_eq!(drawn(&mut render, &core), "half a frame");
}

#[test]
fn a_frame_shows_the_same_however_its_reads_were_cut() {
    // The begin and the release split across reads among them: a read that ends inside one
    // keeps what it has of it for the next.
    let program = format!("ready{BEGIN}\x1b[H\x1b[2Jnew{RELEASE}");
    for reads in every_cut(&program) {
        let mut core = core(5, 20);
        let (last, before) = reads.split_last().unwrap();
        for read in before {
            core.feed(read, Now::default());
            assert!(
                ["", "r", "re", "rea", "read", "ready"].contains(&core.text().as_str()),
                "{reads:?}: {:?}",
                core.text()
            );
        }
        core.feed(last, Now::default());
        assert_eq!(core.text(), "new", "{reads:?}");
        assert!(!core.synchronized(), "{reads:?}");
    }
}

#[test]
fn of_the_frames_in_one_read_the_one_left_open_is_held() {
    let mut core = core(5, 20);
    let frame = |text: &str| format!("{BEGIN}\x1b[H\x1b[2J{text}{RELEASE}");
    core.feed(
        format!("{}{}{BEGIN}\x1b[H\x1b[2Jhalf", frame("one"), frame("two")).as_bytes(),
        Now::default(),
    );
    assert_eq!(core.text(), "two");
    assert!(core.synchronized());
    core.feed(
        format!("{RELEASE}{}", frame("three")).as_bytes(),
        Now::default(),
    );
    assert_eq!(core.text(), "three");
    assert!(
        !core.synchronized(),
        "a read that ends every frame holds none"
    );
}

#[test]
fn a_resize_lets_the_held_frame_go_before_the_grid_changes() {
    let mut core = core(5, 20);
    core.feed(
        format!("before{BEGIN}\x1b[H\x1b[2Jheld").as_bytes(),
        Now::default(),
    );
    core.resize(6, 20, CellPixels::default()).unwrap();
    assert!(!core.synchronized(), "a resize lets go");
    assert_eq!(core.text(), "held");
    // What the program goes on drawing shows as it comes, and its release changes nothing.
    core.feed(format!(" on{RELEASE}").as_bytes(), Now::default());
    assert_eq!(core.text(), "held on");
}

#[test]
fn a_frame_held_past_its_most_is_let_go_of() {
    let mut core = core(5, 20);
    let begun = Now::from_millis(1_000);
    core.feed(format!("before{BEGIN}\x1b[H\x1b[2Jheld").as_bytes(), begun);
    assert_eq!(core.hold_due(), Some(begun.after(HOLD_MOST)));
    let just_before = Now::from_millis(1_000 + 999);
    assert!(!core.let_go_if_due(just_before), "not yet");
    assert_eq!(core.text(), "before");
    assert!(core.let_go_if_due(begun.after(HOLD_MOST)));
    assert!(!core.let_go_if_due(begun.after(HOLD_MOST)), "once");
    assert_eq!(core.text(), "held");
    assert!(core.hold_due().is_none() && !core.synchronized());
    // A frame fed to past its most is let go of by the feed itself.
    let next = Now::from_millis(5_000);
    core.feed(format!("{BEGIN}\x1b[H\x1b[2Jnext").as_bytes(), next);
    core.feed(b" more", next.after(HOLD_MOST));
    assert_eq!(core.text(), "next more");
    assert!(!core.synchronized());
}

#[test]
fn a_frame_of_too_many_bytes_is_let_go_of() {
    let mut core = core(5, 20);
    core.feed(
        format!("before{BEGIN}\x1b[H\x1b[2J").as_bytes(),
        Now::default(),
    );
    let line = "x".repeat(19) + "\r\n";
    core.feed(
        line.repeat(KEPT_MOST / line.len() + 1).as_bytes(),
        Now::default(),
    );
    assert!(!core.synchronized());
    assert!(core.text().starts_with("xxx"), "{:?}", core.text());
}

#[test]
fn a_begin_of_a_form_not_recognised_holds_nothing() {
    // Synchronized output asked among other modes: the frame is drawn as it comes, as a
    // terminal without synchronized output would, and nothing is ever held.
    let mut core = core(5, 20);
    core.feed(b"\x1b[?1049;2026hdrawn", Now::default());
    assert!(core.alternate());
    assert!(!core.synchronized() && core.hold_due().is_none());
    assert_eq!(core.text(), "drawn");
    core.feed(format!(" on{RELEASE}").as_bytes(), Now::default());
    assert_eq!(core.text(), "drawn on");
}

#[test]
fn a_query_inside_a_held_frame_is_answered_as_the_frame_ends() {
    let mut core = core(5, 20);
    core.feed(format!("{BEGIN}abc\x1b[6n").as_bytes(), Now::default());
    assert_eq!(core.replies(), b"", "not while the frame is held");
    core.feed(RELEASE.as_bytes(), Now::default());
    assert_eq!(core.replies(), b"\x1b[1;4R");
}

#[test]
fn clearing_the_history_keeps_the_screen_and_a_frame_held() {
    let mut core = core(3, 20);
    let lines: Vec<String> = (1..=10).map(|n| format!("line {n}")).collect();
    let lines = format!("{}\r\n", lines.join("\r\n"));
    core.feed(lines.as_bytes(), Now::default());
    assert!(core.last_lines(100).starts_with("line 1\n"));
    core.clear_history();
    assert_eq!(core.last_lines(100), "line 9\nline 10");
    assert_eq!(core.text(), "line 9\nline 10");
    // A frame the program holds back stays held, and shows whole as it lets go.
    core.feed(format!("{BEGIN}held").as_bytes(), Now::default());
    core.clear_history();
    assert_eq!(core.text(), "line 9\nline 10");
    core.feed(RELEASE.as_bytes(), Now::default());
    assert_eq!(core.text(), "line 9\nline 10\nheld");
    // What the program is part way through writing is not broken by it: a character, a colour.
    core.feed(b" \xc3", Now::default());
    core.clear_history();
    core.feed(b"\xa9 \x1b[3", Now::default());
    core.clear_history();
    core.feed(b"1mred", Now::default());
    assert_eq!(core.text(), "line 9\nline 10\nheld \u{e9} red");
    // History kept after it, as before.
    core.feed(b"\r\na\r\nb\r\nc", Now::default());
    assert_eq!(
        core.last_lines(100),
        "line 9\nline 10\nheld \u{e9} red\na\nb\nc"
    );
}
