//! The stand-in's `terminals/wait` for `{"kind":"settled"}`, weighed as localixd weighs it
//! (`localixd/docs/terminals.md`): the text showing once more, the program's end, the shell's
//! command done, the output settled, the time out. Each wait is weighed whenever its terminal
//! says something and at the moments a quiet it looks for is due; it is answered on the
//! connection that asked, once.

use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::super::Reply;
use super::super::answer;
use super::Terminal;

/// Output still this long after it changed has settled.
const SETTLE: Duration = Duration::from_millis(400);
/// With no output at all this long, a wait with no text has settled.
const QUIET: Duration = Duration::from_millis(1500);
/// A command at work that reads whole lines and is still this long may be asking a question.
const ASKED: Duration = Duration::from_secs(3);

/// What a terminal's waits weigh, kept as it speaks.
pub(super) struct Track {
    /// When its screen last changed.
    pub(super) changed_at: Instant,
    /// Its screen as last told.
    pub(super) screen: String,
    /// How many commands the shell said ended, and how the last did.
    pub(super) commands: u64,
    pub(super) last: Option<(i32, Duration)>,
    /// When the command at work started.
    pub(super) started: Option<Instant>,
    /// The screen and what was typed at the last input, and the commands ended then.
    pub(super) input: Option<(String, String, u64)>,
}

impl Default for Track {
    fn default() -> Self {
        Self {
            changed_at: Instant::now(),
            screen: String::new(),
            commands: 0,
            last: None,
            started: None,
            input: None,
        }
    }
}

/// One wait not yet answered.
pub(super) struct Wait {
    reply: Reply,
    id: Value,
    text: Option<String>,
    /// How many times its text showed when it began to count.
    before: usize,
    /// How many commands had ended when it began to count.
    commands: u64,
    started: Instant,
    deadline: Instant,
}

/// A wait asked by `message` of `terminal`, on the connection `reply` answers.
pub(super) fn begun(terminal: &Terminal, message: &Value, reply: &Reply) -> Wait {
    let params = &message["params"];
    let wanted = &params["for"];
    let text = wanted["text"]
        .as_str()
        .filter(|text| !text.is_empty())
        .map(str::to_owned);
    let track = &terminal.track;
    let counted = |screen: &str| {
        text.as_ref()
            .map_or(0, |text| screen.matches(text.as_str()).count())
    };
    let (before, commands) = match (&track.input, wanted["afterInput"] == true) {
        (Some((screen, typed, commands)), true) => (counted(screen) + counted(typed), *commands),
        (Some((_, _, commands)), false) => (counted(&track.screen), *commands),
        (None, _) => (counted(&track.screen), track.commands),
    };
    let most = Duration::from_millis(params["timeoutMs"].as_u64().unwrap_or(30_000));
    let started = Instant::now();
    Wait {
        reply: Arc::clone(reply),
        id: message["id"].clone(),
        text,
        before,
        commands,
        started,
        deadline: started + most,
    }
}

/// The waits of `terminal` that end now, taken from it, each with its answer.
pub(super) fn ended(terminal: &mut Terminal) -> Vec<(Reply, Value)> {
    let now = Instant::now();
    let (mut done, mut left) = (vec![], vec![]);
    for wait in std::mem::take(&mut terminal.waits) {
        match weighed(terminal, &wait, now) {
            Some(result) => done.push((
                Arc::clone(&wait.reply),
                answer(&json!({ "id": wait.id }), result),
            )),
            None => left.push(wait),
        }
    }
    terminal.waits = left;
    done
}

/// The next moment one of `terminal`'s waits may end by the time alone.
pub(super) fn due(terminal: &Terminal) -> Option<Instant> {
    let changed = terminal.track.changed_at;
    let moments = terminal.waits.iter().flat_map(|wait| {
        [
            wait.deadline,
            changed + SETTLE,
            wait.started + QUIET,
            changed + ASKED,
        ]
    });
    let now = Instant::now();
    moments.filter(|moment| *moment > now).min()
}

/// The waits of a terminal that closed: each ends as its program did.
pub(super) fn closed(terminal: &mut Terminal) -> Vec<(Reply, Value)> {
    std::mem::take(&mut terminal.waits)
        .into_iter()
        .map(|wait| {
            let result = json!({ "met": wait.text.is_none(), "until": "exited" });
            (wait.reply, answer(&json!({ "id": wait.id }), result))
        })
        .collect()
}

/// How `wait` ends now, if it does: the first of its ends, in the daemon's order.
fn weighed(terminal: &Terminal, wait: &Wait, now: Instant) -> Option<Value> {
    let track = &terminal.track;
    let named = wait.text.is_some();
    if let Some(text) = &wait.text
        && track.screen.matches(text.as_str()).count() > wait.before
    {
        return Some(json!({ "met": true, "until": "matched" }));
    }
    if let Some(code) = terminal.program.ended() {
        return Some(json!({ "met": !named, "until": "exited", "exit": code }));
    }
    let at_work = terminal.program.at_work();
    if let (true, None, Some((exit, took))) = (track.commands > wait.commands, at_work, track.last)
    {
        let took = u64::try_from(took.as_millis()).unwrap_or(u64::MAX);
        return Some(json!({ "met": !named, "until": "finished", "exit": exit, "tookMs": took }));
    }
    let still = now.duration_since(track.changed_at);
    let waited = now.duration_since(wait.started);
    let moved = track.changed_at > wait.started;
    let settled = match at_work {
        _ if named => false,
        Some(true) => still >= ASKED,
        Some(false) => false,
        None => (moved && still >= SETTLE) || (!moved && waited >= QUIET),
    };
    if settled {
        return Some(json!({ "met": true, "until": "settled" }));
    }
    if now >= wait.deadline {
        let until = if !named && at_work.is_some() {
            "running"
        } else {
            "deadline"
        };
        return Some(json!({ "met": false, "until": until }));
    }
    None
}
