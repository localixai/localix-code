//! A terminal of localixd's draws as the app's own engine drew the same session: each recording
//! of a real session (`tests/fixtures/terminal/*.cast`), as the frames a `serve` sent for its
//! output (`tests/fixtures/terminal/daemon/*.jsonl`) taken by the app's client and a `Session`,
//! painted at 2× in dark and light and held to the pictures the app's own engine drew of it
//! before the terminals were localixd's (`tests/fixtures/view/daemon/*.png`), every pixel within
//! a colour difference of 3 (CIE76). Some cases mark the screen as a viewer would: a word
//! selected by two clicks, a find's matches and the current one.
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
#[path = "support/played.rs"]
mod played;
#[path = "support/png.rs"]
#[expect(dead_code, reason = "the pictures are read here, never written")]
mod png;
#[path = "support/serve.rs"]
mod serve;

use std::fmt::Write as _;
use std::path::{Path, PathBuf};

use cast::{Cast, Event};
use localix_code::browser::{TermLook, term_picture};
use serde_json::json;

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

/// The picture the app's own engine drew of case `name` in `shade`.
fn kept(name: &str, shade: &str) -> png::Pixels {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/view/daemon")
        .join(format!("{name}-{shade}.png"));
    png::load(&path)
}

#[test]
fn a_daemons_terminal_draws_as_the_apps_own_engine_drew_it() {
    if let Some(localixd) = std::env::var_os("LOCALIX_CODE_RECORD_DAEMON") {
        (CASES.iter()).for_each(|(name, played, marks)| {
            record(name, played, *marks, Path::new(&localixd));
        });
    }
    let mut report = String::new();
    let mut apart = vec![];
    for (name, _, marks) in CASES {
        for dark in [true, false] {
            let look = TermLook::new(dark, 2.0);
            let daemon = played::played(name, &look, None);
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
            let shade = if dark { "dark" } else { "light" };
            let (a, b) = (kept(name, shade), term_picture(&daemon, &look).unwrap());
            assert_eq!((a.width, a.height), (b.width, b.height), "{name}");
            let differ = (a.rgba.chunks(4).zip(b.rgba.chunks(4)))
                .filter(|(a, b)| colour::delta(a, b) > 3.0)
                .count();
            let _ = writeln!(
                report,
                "{name}-{shade}: {differ} of {} pixels differ",
                a.width * a.height
            );
            if differ > 0 {
                apart.push(format!("{name}-{shade}: {differ} pixels"));
            }
        }
    }
    eprintln!("{report}");
    assert!(apart.is_empty(), "drawn apart:\n{}", apart.join("\n"));
}

/// Records case `name`'s frames, of the session `played` marked by `marks`, from a `serve` of
/// `localixd`.
fn record(name: &str, played: &str, marks: Marks, localixd: &Path) {
    let cast = Cast::read(&fixture(&format!("{played}.cast")));
    let mut asks = vec![];
    if let Some((x, y)) = marks.word {
        let word = json!({ "select": { "action": "word", "x": x, "y": y } });
        asks.push(("_ai.localix/terminals/select", word));
    }
    if let Some(text) = marks.find {
        let find = json!({ "find": { "type": "query", "text": text } });
        asks.push(("_ai.localix/terminals/find", find));
    }
    let size = (cast.columns, cast.rows);
    played::keep(name, &output(&cast), size, &asks, localixd);
}
