//! The terminal's drawer of a command's progress, on stderr: the frame drawn over the last one in
//! place, a spinner's next frame each [`FRAME`] while the command runs (E5: drawing, not asking).
//! The cursor stays below the frame, so a command stopped by Ctrl-C leaves the terminal as it
//! was. Only when stderr is a
//! terminal that can move its cursor; colours unless `NO_COLOR` is set. Anywhere else nothing is
//! drawn and the command's own output is all there is.

use std::fmt::Write as _;
use std::io::{IsTerminal as _, Write as _};
use std::time::Instant;

use tokio::sync::{mpsc, watch};
use tokio::task::JoinHandle;

use super::view::{FRAME, Look, View};
use super::{Downloaded, Event, Progress};

/// How many steps may wait for the drawer.
const WAITING: usize = 16;

/// A command's progress and the drawer of it, if a terminal watches.
#[derive(Debug)]
pub struct Watching {
    progress: Progress,
    drawer: Option<JoinHandle<()>>,
}

impl Watching {
    /// Where the command tells its steps.
    #[must_use]
    pub const fn progress(&self) -> &Progress {
        &self.progress
    }

    /// Waits for the last frame: the command's own output goes after it.
    pub async fn finish(self) {
        let Self { progress, drawer } = self;
        drop(progress);
        if let Some(drawer) = drawer {
            drop(drawer.await);
        }
    }
}

/// A progress drawn on stderr, `width` columns wide, when it is a terminal, else one told to
/// nothing.
#[must_use]
pub fn watch(env: &std::collections::BTreeMap<String, String>, width: usize) -> Watching {
    let dumb = env.get("TERM").is_none_or(|term| term == "dumb");
    if dumb || !std::io::stderr().is_terminal() {
        return Watching {
            progress: Progress::none(),
            drawer: None,
        };
    }
    let look = Look {
        color: env.get("NO_COLOR").is_none_or(String::is_empty),
        width,
    };
    let (sender, events) = mpsc::channel(WAITING);
    let progress = Progress::to(sender);
    let drawer = tokio::spawn(draw(events, progress.downloaded(), look));
    Watching {
        progress,
        drawer: Some(drawer),
    }
}

/// Draws each event and each frame until the command's progress is dropped.
async fn draw(
    mut events: mpsc::Receiver<Event>,
    downloaded: watch::Receiver<Downloaded>,
    look: Look,
) {
    let began = Instant::now();
    let mut view = View::default();
    let mut drawn = 0;
    loop {
        tokio::select! {
            event = events.recv() => match event {
                Some(event) => view.apply(event, began.elapsed()),
                None => break,
            },
            () = tokio::time::sleep(FRAME) => {}
        }
        drawn = frame(&view, &downloaded, look, began, drawn);
    }
    if frame(&view, &downloaded, look, began, drawn) > 0 {
        // A blank line between the steps and what the command says after them.
        put("\n");
    }
}

/// The frame drawn over the `drawn` lines before it; how many it drew.
fn frame(
    view: &View,
    downloaded: &watch::Receiver<Downloaded>,
    look: Look,
    began: Instant,
    drawn: usize,
) -> usize {
    let bytes = downloaded.borrow().now();
    let lines = view.lines(began.elapsed(), bytes, look);
    let mut text = String::new();
    if drawn > 0 {
        // To the first line drawn, and everything below it cleared.
        let _infallible = write!(text, "\x1b[{drawn}F\x1b[J");
    }
    for line in &lines {
        text.push_str(line);
        text.push('\n');
    }
    put(&text);
    lines.len()
}

/// `text` on stderr; a terminal that went away costs the drawing only.
fn put(text: &str) {
    let mut stderr = std::io::stderr().lock();
    drop(stderr.write_all(text.as_bytes()));
    drop(stderr.flush());
}
