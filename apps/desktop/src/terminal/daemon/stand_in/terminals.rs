//! The stand-in's terminals: `_ai.localix/terminals/*` answered as localixd answers them, each
//! terminal's program the stand-in's small shell (`program.rs`). What a terminal says goes to
//! every connection, as the daemon's notifications do: its whole screen as a frame on each
//! change, the program in front, the shell's steps, its end. It holds at most as many terminals
//! as it is told, refusing one more as the daemon does, and a terminal holds its place until it
//! is closed.

use std::collections::BTreeMap;
use std::io;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::program::Program;
use super::{Answering, Push, Reply, StandIn, answer, notify, refusal};

mod told;
mod waits;

use told::{said, typed};

/// A call refused: its code, its words, and the daemon's reason where it gives one.
type Refused = (i64, String, Option<String>);

/// What the daemon says of a terminal it has no room for.
const NO_ROOM: &str = "terminals are open at once: close one";

/// A stand-in daemon serving terminals.
pub struct Terminals {
    stand_in: StandIn,
    model: Arc<Model>,
}

struct Model {
    held: Mutex<Held>,
    push: OnceLock<Push>,
}

struct Held {
    most: usize,
    next: u32,
    open: BTreeMap<String, Terminal>,
}

struct Terminal {
    program: Program,
    size: (usize, usize),
    cwd: String,
    /// The program in front last told, to tell only a change.
    front: Option<(u32, Vec<String>)>,
    /// Whether its end was told.
    ended: bool,
    /// Whether a waking is due for the program's sleep.
    waking: bool,
    /// Whether its screen is owed whole though it did not change (an attach, a resize).
    owed: bool,
    track: waits::Track,
    waits: Vec<waits::Wait>,
}

/// What a terminal's change sends: its notifications to everyone, the answers of the waits it
/// ended to their askers; and what is due after it: the program's waking, a wait's moment.
#[derive(Default)]
struct Change {
    said: Vec<Value>,
    answered: Vec<(Reply, Value)>,
    sleep: Option<Duration>,
    due: Option<Instant>,
}

impl Terminals {
    /// A stand-in serving terminals on `socket`, holding at most `most` at once.
    ///
    /// # Errors
    /// Why the socket could not be bound.
    pub fn serve(socket: PathBuf, most: usize) -> io::Result<Self> {
        let model = Arc::new(Model {
            held: Mutex::new(Held {
                most,
                next: 1,
                open: BTreeMap::new(),
            }),
            push: OnceLock::new(),
        });
        let answering = Arc::clone(&model);
        let answer: Answering = Arc::new(move |message, reply| answering.answer(message, reply));
        let stand_in = StandIn::serve_with(socket, answer)?;
        let _ = model.push.set(stand_in.pusher());
        Ok(Self { stand_in, model })
    }

    /// The stand-in itself: its socket, and a message sent unasked.
    #[must_use]
    pub const fn stand_in(&self) -> &StandIn {
        &self.stand_in
    }

    /// The process of terminal `id`'s program, as `ofProcess` knows it.
    #[must_use]
    pub fn pid(&self, id: &str) -> Option<u32> {
        let held = crate::lock(&self.model.held);
        held.open.get(id).map(|terminal| terminal.program.front().0)
    }
}

impl Model {
    fn answer(self: &Arc<Self>, message: &Value, reply: &Reply) -> Vec<Value> {
        let method = message["method"].as_str().unwrap_or_default();
        let Some(method) = method.strip_prefix("_ai.localix/terminals/") else {
            return vec![refusal(message, -32601, "no such method", None)];
        };
        let params = &message["params"];
        let id = params["terminalId"].as_str().unwrap_or_default().to_owned();
        let result = match method {
            "open" => self.open(params),
            "ofProcess" => Ok(Some(self.of_process(params["pid"].as_u64()))),
            "attach" | "input" | "resize" | "text" | "clear" | "close" | "wait" => {
                self.of_terminal(method, &id, (message, reply))
            }
            "copy" => Ok(Some(json!({ "text": "" }))),
            "find" => Ok(Some(json!({ "at": 0, "total": 0 }))),
            _ => Ok(Some(json!({}))),
        };
        match result {
            Ok(Some(result)) => vec![answer(message, result)],
            // A wait not over yet: answered when it is.
            Ok(None) => vec![],
            Err((code, text, reason)) => vec![refusal(message, code, &text, reason.as_deref())],
        }
    }

    fn open(&self, params: &Value) -> Result<Option<Value>, Refused> {
        let mut held = crate::lock(&self.held);
        if held.open.len() >= held.most {
            let reason = format!("at most {} {NO_ROOM}", held.most);
            return Err((-32603, "no room for another terminal".into(), Some(reason)));
        }
        let n = held.next;
        held.next += 1;
        let id = format!("f-{n}");
        let size = |key: &str, or: usize| count(&params[key]).unwrap_or(or);
        let command = params["source"]["command"].as_str();
        let env: Vec<(String, String)> = (params["env"].as_array().into_iter().flatten())
            .filter_map(|var| Some((var["name"].as_str()?.into(), var["value"].as_str()?.into())))
            .collect();
        let restore = params["restore"].as_str();
        let program = Program::new(command, restore, &env, 70_000 + n * 10);
        let terminal = Terminal {
            program,
            size: (size("cols", 80), size("rows", 24)),
            cwd: params["cwd"].as_str().unwrap_or("/").to_owned(),
            front: None,
            ended: false,
            waking: false,
            owed: true,
            track: waits::Track::default(),
            waits: vec![],
        };
        held.open.insert(id.clone(), terminal);
        Ok(Some(json!({ "terminalId": id })))
    }

    fn of_process(&self, pid: Option<u64>) -> Value {
        let held = crate::lock(&self.held);
        let found = (held.open.iter()).find(|(_, terminal)| {
            let (front, _) = terminal.program.front();
            pid.is_some_and(|pid| (u64::from(front) / 10) == pid / 10)
        });
        found.map_or_else(|| json!({}), |(id, _)| json!({ "terminalId": id }))
    }

    fn of_terminal(
        self: &Arc<Self>,
        method: &str,
        id: &str,
        (message, reply): (&Value, &Reply),
    ) -> Result<Option<Value>, Refused> {
        let params = &message["params"];
        let mut held = crate::lock(&self.held);
        if method == "close" {
            let mut closed = held.open.remove(id);
            drop(held);
            let answered = closed.as_mut().map(waits::closed).unwrap_or_default();
            if closed.is_some_and(|terminal| !terminal.ended) {
                let exited = json!({ "terminalId": id, "signal": 1 });
                self.tell(&[notify("_ai.localix/terminals/exited", exited)]);
            }
            answered.iter().for_each(|(reply, answer)| reply(answer));
            return Ok(Some(json!({})));
        }
        let no_such = || (-32602, format!("no terminal {id}"), None);
        let terminal = held.open.get_mut(id).ok_or_else(no_such)?;
        let result = match method {
            "attach" => {
                terminal.owed = true;
                terminal.front = None;
                terminal.ended = false;
                Some(json!({}))
            }
            "input" => {
                let events = params["events"].as_array().into_iter().flatten();
                let typed: String = events.map(typed).collect();
                let (screen, commands) = (terminal.track.screen.clone(), terminal.track.commands);
                terminal.track.input = Some((screen, typed.clone(), commands));
                terminal.program.typed(&typed);
                Some(json!({}))
            }
            "resize" => {
                let size = |key: &str, was: usize| count(&params[key]).unwrap_or(was);
                terminal.size = (size("cols", terminal.size.0), size("rows", terminal.size.1));
                terminal.owed = true;
                Some(json!({}))
            }
            "text" => {
                let text = match params["from"].as_str() {
                    Some("history") => {
                        let all = terminal.program.text();
                        let lines: Vec<&str> = all.lines().collect();
                        let from = lines
                            .len()
                            .saturating_sub(count(&params["lines"]).unwrap_or(1000));
                        lines[from..].join("\n")
                    }
                    _ => terminal.program.screen(terminal.size.1).0.join("\n"),
                };
                Some(json!({ "text": text.trim_end() }))
            }
            "wait" => {
                let wait = waits::begun(terminal, message, reply);
                terminal.waits.push(wait);
                None
            }
            _ => {
                terminal.program.clear(terminal.size.1);
                terminal.owed = true;
                Some(json!({}))
            }
        };
        let change = changed(id, terminal);
        drop(held);
        self.done(id, &change);
        Ok(result)
    }

    /// `change` of terminal `id` sent, and what is due after it set to come.
    fn done(self: &Arc<Self>, id: &str, change: &Change) {
        self.tell(&change.said);
        change
            .answered
            .iter()
            .for_each(|(reply, answer)| reply(answer));
        if let Some(time) = change.sleep {
            self.after(id, time, |terminal| {
                terminal.waking = false;
                terminal.program.woke();
            });
        }
        if let Some(due) = change.due {
            self.after(id, due.saturating_duration_since(Instant::now()), |_| {});
        }
    }

    /// After `time`, `then` done to terminal `id` (if it is still open) and its waits weighed.
    fn after(self: &Arc<Self>, id: &str, time: Duration, then: fn(&mut Terminal)) {
        let (model, id) = (Arc::downgrade(self), id.to_owned());
        let later = std::thread::Builder::new().name("stand-in-later".into());
        let spawned = later.spawn(move || {
            sleep(time);
            let Some(model) = model.upgrade() else { return };
            let mut held = crate::lock(&model.held);
            let Some(terminal) = held.open.get_mut(&id) else {
                return;
            };
            then(terminal);
            let change = changed(&id, terminal);
            drop(held);
            model.done(&id, &change);
        });
        if let Err(why) = spawned {
            log::warn!("stand-in: no thread for what comes later: {why}");
        }
    }

    fn tell(&self, said: &[Value]) {
        if let Some(push) = self.push.get() {
            said.iter().for_each(|message| push(message));
        }
    }
}

/// What terminal `id` says after a change, the waits it ends, and what is due after it.
fn changed(id: &str, terminal: &mut Terminal) -> Change {
    let said = said(id, terminal);
    let answered = waits::ended(terminal);
    let sleep = terminal.program.sleeps().filter(|_| !terminal.waking);
    terminal.waking |= sleep.is_some();
    let due = waits::due(terminal);
    Change {
        said,
        answered,
        sleep,
        due,
    }
}

/// Waits `time`: the stand-in's `sleep`, as long as the program asked.
#[expect(
    clippy::disallowed_methods,
    reason = "a test's stand-in plays a program's sleep: nothing else ends it"
)]
fn sleep(time: Duration) {
    std::thread::sleep(time);
}

/// A count a call names, where it names one.
fn count(value: &Value) -> Option<usize> {
    usize::try_from(value.as_u64()?).ok()
}

#[cfg(test)]
#[path = "terminals_tests.rs"]
mod tests;
