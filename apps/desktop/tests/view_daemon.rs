//! A terminal of localixd's draws as the app's own does: each recording of a real session
//! (`tests/fixtures/terminal/*.cast`) played through the app's engine (`Core` and `Render`, what
//! a `Session` draws) and, through the daemon, as the frames a `serve` sent for the same output
//! (`tests/fixtures/terminal/daemon/*.jsonl`) taken by the app's client and `DaemonSurface`; both
//! painted at 2× in dark and light, and held to the same pixels (CIE76 within 3). Some cases mark
//! the screen as a viewer would, the same on both sides: a word selected by two clicks, a find's
//! matches and the current one.
//!
//! The daemon's frames are recorded from a real `serve`: `LOCALIX_CODE_RECORD_DAEMON=<localixd>`
//! runs it in a folder of the test's own (its `LOCALIXD_HOME` and `HOME`), grants that folder's
//! `local` a shell, and opens one whose `SHELL` writes the recording's output and, for a case
//! with marks, waits while its viewer's selection and find are asked, then exits.

#![cfg(target_os = "macos")]
#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a panic fails the test"
)]

#[path = "support/cast.rs"]
mod cast;
#[path = "support/colour.rs"]
mod colour;
#[path = "support/serve.rs"]
mod serve;

use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use cast::{Cast, Event};
use localix_code::browser::{TermLook, term_picture};
use localix_code::surface::{Button, FindStep, Frame, Geometry, Mouse, MouseAction, Surface};
use localix_code::terminal::daemon::{Client, DaemonSurface};
use localix_code::terminal::{Core, Render};
use serde_json::{Value, json};

/// What a case's viewer marked on the screen once the output was in.
#[derive(Clone, Copy)]
struct Marks {
    /// The word at this cell (column, row), selected by two clicks.
    word: Option<(u16, u16)>,
    /// What a find looked for.
    find: Option<&'static str>,
}

const UNMARKED: Marks = Marks {
    word: None,
    find: None,
};

/// Each case: the name of its frames' recording, the session it plays (every one but `resize`,
/// whose sizes change while it plays: a recorded shell is opened at one size and told no other),
/// and what its viewer marked.
const CASES: [(&str, &str, Marks); 11] = [
    ("bash", "bash", UNMARKED),
    ("boxes", "boxes", UNMARKED),
    ("pager", "pager", UNMARKED),
    ("progress", "progress", UNMARKED),
    ("scroll", "scroll", UNMARKED),
    ("top", "top", UNMARKED),
    ("vim", "vim", UNMARKED),
    ("wide", "wide", UNMARKED),
    ("zsh", "zsh", UNMARKED),
    // `under` in `red under orange`.
    (
        "bash-selected",
        "bash",
        Marks {
            word: Some((6, 7)),
            find: None,
        },
    ),
    // The file names of `ls` and `cat`'s complaint, the newest the current one.
    (
        "zsh-found",
        "zsh",
        Marks {
            word: None,
            find: Some("txt"),
        },
    ),
];

/// The two clicks on `(x, y)` that select its word, in a grid of 10 by 20 pixel cells.
fn double_click((x, y): (u16, u16)) -> [Mouse; 4] {
    let click = |action, ms: u64| Mouse {
        x: f32::from(x) * 10.0 + 5.0,
        y: f32::from(y) * 20.0 + 10.0,
        button: Some(Button::Left),
        action,
        mods: localix_code::surface::Mods::default(),
        time_ns: (1_000 + ms) * 1_000_000,
    };
    [
        click(MouseAction::Press, 0),
        click(MouseAction::Release, 20),
        click(MouseAction::Press, 100),
        click(MouseAction::Release, 120),
    ]
}

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/terminal")
        .join(name)
}

/// What the program wrote, in order.
fn output(cast: &Cast) -> String {
    (cast.events.iter())
        .map(|(_, event)| match event {
            Event::Output(text) => text.as_str(),
            Event::Resize(..) => panic!("a recording that resizes"),
        })
        .collect()
}

/// The recording through the app's own engine, marked as the case's viewer marked it.
fn own(cast: &Cast, look: &TermLook, marks: Marks) -> Frame {
    let mut core = Core::new(cast.rows, cast.columns).unwrap();
    core.set_colors(&look.palette());
    core.feed(output(cast).as_bytes());
    if let Some(at) = marks.word {
        let geometry = Geometry {
            width: u32::from(cast.columns) * 10,
            height: u32::from(cast.rows) * 20,
            cell_width: 10,
            cell_height: 20,
            ..Geometry::default()
        };
        for click in double_click(at) {
            core.select(&click, &geometry);
        }
    }
    if let Some(text) = marks.find {
        core.find(&FindStep::Needle(text.into()));
    }
    let mut frame = Frame::default();
    let mut render = Render::new().unwrap();
    assert!(render.frame(&core, &mut frame, true));
    (frame.matches, frame.current) = core.found_in_view(render.scroll().offset, cast.rows);
    frame
}

/// The recording's frames of the daemon's through the app's client and `DaemonSurface`, once
/// the program has ended; the words for the end left out, as the engine has none.
fn daemon(name: &str, cast: &Cast, look: &TermLook) -> Frame {
    let text = std::fs::read_to_string(fixture(&format!("daemon/{name}.jsonl")))
        .unwrap_or_else(|why| panic!("{name}: no recording of the daemon's frames ({why})"));
    let lines: Vec<Value> = text
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    let frames = lines
        .iter()
        .filter_map(|line| line.get("frame").cloned())
        .collect();
    let exited = lines
        .iter()
        .find_map(|line| line.get("exited").cloned())
        .unwrap();
    let replay = serve::Replay::new(name, frames, exited);
    let client = Client::new(
        replay.socket.clone(),
        Arc::new(|| Err("no daemon to start".into())),
    );
    let surface = DaemonSurface::open(&client, Path::new("/"), (cast.columns, cast.rows)).unwrap();
    surface.colors(&look.palette());
    // One wake owed is enough: each looks at the whole frame.
    let (woken, wakes) = std::sync::mpsc::sync_channel(1);
    surface.on_changed(move || {
        let _ = woken.try_send(());
    });
    loop {
        let mut frame = Frame::default();
        if surface.frame(&mut frame, true) && frame.ended.is_some() {
            frame.ended = None;
            return frame;
        }
        if wakes.recv_timeout(Duration::from_secs(5)).is_err() {
            break;
        }
    }
    panic!("{name}: the daemon's terminal never ended");
}

/// The first row whose text differs, to say where two frames part.
fn parted(own: &Frame, daemon: &Frame) -> Option<String> {
    let line = |row: &localix_code::surface::Row| -> String {
        (row.cells.iter())
            .map(|cell| match row.text_of(cell) {
                "" => " ",
                text => text,
            })
            .collect::<String>()
            .trim_end()
            .to_owned()
    };
    (own.rows.iter().zip(&daemon.rows))
        .map(|(a, b)| (a.y, line(a), line(b)))
        .find(|(_, a, b)| a != b)
        .map(|(y, a, b)| format!("row {y}: {a:?} against {b:?}"))
}

#[test]
fn a_daemons_terminal_draws_the_same_pixels_as_the_apps_own() {
    if let Some(localixd) = std::env::var_os("LOCALIX_CODE_RECORD_DAEMON") {
        (CASES.iter()).for_each(|(name, played, marks)| {
            record(name, played, *marks, Path::new(&localixd));
        });
    }
    let mut report = String::new();
    let mut apart = vec![];
    for (name, played, marks) in CASES {
        let cast = Cast::read(&fixture(&format!("{played}.cast")));
        for dark in [true, false] {
            let look = TermLook::new(dark, 2.0);
            let (own, daemon) = (own(&cast, &look, marks), daemon(name, &cast, &look));
            if marks.word.is_some() {
                assert!(
                    daemon.rows.iter().any(|row| row.selected.is_some()),
                    "{name}"
                );
            }
            if marks.find.is_some() {
                assert!(
                    !daemon.matches.is_empty() && daemon.current.is_some(),
                    "{name}"
                );
            }
            let (a, b) = (
                term_picture(&own, &look).unwrap(),
                term_picture(&daemon, &look).unwrap(),
            );
            assert_eq!((a.width, a.height), (b.width, b.height), "{name}");
            let differ = (a.rgba.chunks(4).zip(b.rgba.chunks(4)))
                .filter(|(a, b)| colour::delta(a, b) > 3.0)
                .count();
            let shade = if dark { "dark" } else { "light" };
            let _ = writeln!(
                report,
                "{name}-{shade}: {differ} of {} pixels differ",
                a.width * a.height
            );
            if differ > 0 {
                apart.push(format!(
                    "{name}-{shade}: {differ} pixels; {:?}",
                    parted(&own, &daemon)
                ));
            }
        }
    }
    eprintln!("{report}");
    assert!(apart.is_empty(), "drawn apart:\n{}", apart.join("\n"));
}

/// Records case `name`'s frames, of the session `played` marked by `marks`, from a `serve` of
/// `localixd` in a folder of its own: the daemon's in `lxd/`, the shell opened in `work/`.
fn record(name: &str, played: &str, marks: Marks, localixd: &Path) {
    let cast = Cast::read(&fixture(&format!("{played}.cast")));
    let root = std::env::temp_dir().join(format!("lc-rec-{}-{name}", std::process::id()));
    let work = root.join("work");
    std::fs::create_dir_all(&work).unwrap();
    let written = root.join("output");
    std::fs::write(&written, output(&cast)).unwrap();
    let mut asks = vec![];
    if let Some((x, y)) = marks.word {
        let word = json!({ "select": { "action": "word", "x": x, "y": y } });
        asks.push(("_ai.localix/terminals/select", word));
    }
    if let Some(text) = marks.find {
        let find = json!({ "find": { "type": "query", "text": text } });
        asks.push(("_ai.localix/terminals/find", find));
    }
    let mut script = format!("stty -opost -echo\ncat '{}'", written.display());
    if !asks.is_empty() {
        // The shell stays while its viewer's marks are asked, then ends as the others do.
        let wait = serve::SETTLED.as_secs() + 2;
        let _ = write!(script, "\nsleep {wait}");
    }
    let daemon = serve::Daemon::start(localixd, &root, &script);
    let socket = daemon.socket();
    let (frames, exited) = serve::record(&socket, &work, (cast.columns, cast.rows), &asks);
    drop(daemon);
    let mut text = String::new();
    for frame in frames {
        let _ = writeln!(text, "{}", json!({ "frame": frame }));
    }
    let _ = writeln!(text, "{}", json!({ "exited": exited }));
    let path = fixture(&format!("daemon/{name}.jsonl"));
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}
