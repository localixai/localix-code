//! A terminal of localixd's draws as the app's own does: each recording of a real session
//! (`tests/fixtures/terminal/*.cast`) played through the app's engine (`Core` and `Render`, what
//! a `Session` draws) and, through the daemon, as the frames a `serve` sent for the same output
//! (`tests/fixtures/terminal/daemon/*.jsonl`) taken by the app's client and `DaemonSurface`; both
//! painted at 2× in dark and light, and held to the same pixels (CIE76 within 3).
//!
//! The daemon's frames are recorded from a real `serve`: `LOCALIX_CODE_RECORD_DAEMON=<localixd>`
//! runs it in a folder of the test's own (its `LOCALIXD_HOME` and `HOME`), grants that folder's
//! `local` a shell, and opens one whose `SHELL` writes the recording's output and exits.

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
use localix_code::surface::{Frame, Surface};
use localix_code::terminal::daemon::{Client, DaemonSurface};
use localix_code::terminal::{Core, Render};
use serde_json::{Value, json};

/// Every recording but `resize`, whose sizes change while it plays: a recorded shell is opened
/// at one size and told no other.
const RECORDINGS: [&str; 9] = [
    "bash", "boxes", "pager", "progress", "scroll", "top", "vim", "wide", "zsh",
];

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

/// The recording through the app's own engine.
fn own(cast: &Cast, look: &TermLook) -> Frame {
    let mut core = Core::new(cast.rows, cast.columns).unwrap();
    core.set_colors(&look.palette());
    core.feed(output(cast).as_bytes());
    let mut frame = Frame::default();
    assert!(Render::new().unwrap().frame(&core, &mut frame, true));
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
        RECORDINGS
            .iter()
            .for_each(|name| record(name, Path::new(&localixd)));
    }
    let mut report = String::new();
    let mut apart = vec![];
    for name in RECORDINGS {
        let cast = Cast::read(&fixture(&format!("{name}.cast")));
        for dark in [true, false] {
            let look = TermLook::new(dark, 2.0);
            let (own, daemon) = (own(&cast, &look), daemon(name, &cast, &look));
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

/// Records `name`'s frames from a `serve` of `localixd` in a folder of its own: the daemon's
/// in `lxd/`, the shell opened in `work/`.
fn record(name: &str, localixd: &Path) {
    let cast = Cast::read(&fixture(&format!("{name}.cast")));
    let root = std::env::temp_dir().join(format!("lc-rec-{}-{name}", std::process::id()));
    let work = root.join("work");
    std::fs::create_dir_all(&work).unwrap();
    let written = root.join("output");
    std::fs::write(&written, output(&cast)).unwrap();
    let script = format!("stty -opost -echo\ncat '{}'", written.display());
    let daemon = serve::Daemon::start(localixd, &root, &script);
    let socket = daemon.socket();
    let (frames, exited) = serve::record(&socket, &work, (cast.columns, cast.rows));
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
