//! Terminals of localixd's drawn from what a real `serve` sent: each recording
//! (`tests/fixtures/terminal/daemon/<name>.jsonl`, a frame or the end a line) played by a
//! `Replay` to the app's client and a `Session`, which takes its frames as it takes any
//! daemon's; and `keep`, which records one anew from a real `serve` of a `localixd`
//! (`LOCALIX_CODE_RECORD_DAEMON=<localixd>`): its shell writes the output given and, where a
//! viewer asks something of it once the output is in (a selection, a find), waits while it is
//! asked, then exits.

use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use localix_code::browser::TermLook;
use localix_code::surface::{Frame, Surface};
use localix_code::terminal::daemon::Client;
use localix_code::terminal::{Opening, Session};
use serde_json::{Value, json};

use super::serve;

fn recording(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/terminal/daemon")
        .join(format!("{name}.jsonl"))
}

/// Recording `name`'s frames, in order, and how its program exited.
pub(crate) fn kept(name: &str) -> (Vec<Value>, Value) {
    let text = std::fs::read_to_string(recording(name))
        .unwrap_or_else(|why| panic!("{name}: no recording of the daemon's frames ({why})"));
    let lines: Vec<Value> = (text.lines())
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    let frames = (lines.iter())
        .filter_map(|line| line.get("frame").cloned())
        .collect();
    let exited = (lines.iter())
        .find_map(|line| line.get("exited").cloned())
        .unwrap();
    (frames, exited)
}

/// The frame recording `name` leaves in `look`'s colours, its first `upto` frames played (all,
/// without one), once the program has ended; the words for the end left out.
pub(crate) fn played(name: &str, look: &TermLook, upto: Option<usize>) -> Frame {
    let (mut frames, exited) = kept(name);
    frames.truncate(upto.unwrap_or(frames.len()));
    let replay = serve::Replay::new(name, frames, exited);
    let client = Client::new(
        replay.socket.clone(),
        Arc::new(|| Err("no daemon to start".into())),
    );
    let opening = Opening {
        command: "",
        dir: Path::new("/"),
        before: "",
        env: None,
    };
    let session = Session::open(&client, &opening).unwrap();
    session.colors(&look.palette());
    // One wake owed is enough: each looks at the whole frame.
    let (woken, wakes) = std::sync::mpsc::sync_channel(1);
    session.on_changed(move || {
        let _ = woken.try_send(());
    });
    loop {
        let mut frame = Frame::default();
        if session.frame(&mut frame, true) && frame.ended.is_some() {
            frame.ended = None;
            return frame;
        }
        if wakes.recv_timeout(Duration::from_secs(5)).is_err() {
            break;
        }
    }
    panic!("{name}: the daemon's terminal never ended");
}

/// Records `output` as recording `name` from a `serve` of `localixd` in a folder of its own (the
/// daemon's in `lxd/`, the shell opened in `work/` at `size`), `asks` asked of it once the
/// output is in.
pub(crate) fn keep(
    name: &str,
    output: &str,
    size: (u16, u16),
    asks: &[(&str, Value)],
    localixd: &Path,
) {
    let root = std::env::temp_dir().join(format!("lc-rec-{}-{name}", std::process::id()));
    let work = root.join("work");
    std::fs::create_dir_all(&work).unwrap();
    let written = root.join("output");
    std::fs::write(&written, output).unwrap();
    let mut script = format!("stty -opost -echo\ncat '{}'", written.display());
    if !asks.is_empty() {
        // The shell stays while its viewer's marks are asked, then ends as the others do.
        let wait = serve::SETTLED.as_secs() + 2;
        let _ = write!(script, "\nsleep {wait}");
    }
    let daemon = serve::Daemon::start(localixd, &root, &script);
    let (frames, exited) = serve::record(&daemon.socket(), &work, size, asks);
    drop(daemon);
    let mut text = String::new();
    for frame in frames {
        let _ = writeln!(text, "{}", json!({ "frame": frame }));
    }
    let _ = writeln!(text, "{}", json!({ "exited": exited }));
    let path = recording(name);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}
