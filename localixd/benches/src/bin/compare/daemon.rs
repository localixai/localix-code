//! The daemon under measurement and a client's side of a conversation with it (ACP v2, one JSON
//! message per line on stdio): `localixd acp --embedded` is both in one process
//! ([`Daemon::spawn`]); `localixd serve` runs apart ([`Served`]) and each `localixd acp` joins it
//! as one more client ([`Served::join`]), so what several watchers cost is read from the daemon's
//! process alone.

use crate::Failure;
use crate::home::Home;
use crate::process::{Program, Sample};
use serde_json::{Value, json};
use std::ffi::OsString;
use std::io::{BufRead, BufReader, Write};
use std::process::ChildStdin;
use std::sync::mpsc::{Receiver, RecvTimeoutError, sync_channel};
use std::time::{Duration, Instant, SystemTime};

/// How long one answer may take before the run fails: far longer than any answer takes, so a
/// failure is a missing answer, never a slow machine.
const ANSWER_WITHIN: Duration = Duration::from_secs(120);

/// The messages a reader may hold before it waits for the bench to take them (bounded, S6).
const QUEUE: usize = 1 << 16;

/// What `serve` says on stdout once it listens, up to its socket.
const SERVING: &str = "localixd: serving on ";

/// One message of the daemon's and the moment its line was read.
#[derive(Debug, Clone)]
pub(crate) struct Heard {
    /// When the whole line was read, before it was parsed.
    pub(crate) at: SystemTime,
    /// The message.
    pub(crate) message: Value,
}

/// A process that speaks for the daemon on stdio, and the client's side of its conversation.
#[derive(Debug)]
pub(crate) struct Daemon {
    // Before the program: its input closes first, which is how a client ends `acp`.
    stdin: Option<ChildStdin>,
    lines: Receiver<Heard>,
    next_id: u64,
    program: Program,
}

/// `localixd serve`, the daemon alone in its process.
#[derive(Debug)]
pub(crate) struct Served {
    program: Program,
    command: Vec<OsString>,
}

impl Served {
    /// Starts `serve` in `home` and waits until it says it listens.
    pub(crate) fn start(command: &[OsString], home: &Home) -> Result<Self, Failure> {
        let (mut program, _) = Program::start(command, &["serve"], home)?;
        let stdout = program
            .child()?
            .stdout
            .take()
            .ok_or_else(|| Failure::new("no stdout"))?;
        let mut line = String::new();
        BufReader::new(stdout)
            .read_line(&mut line)
            .map_err(|e| Failure::io("serve's first line", &e))?;
        if !line.starts_with(SERVING) {
            return Err(program.ended(&format!("serve said {line:?}")));
        }
        Ok(Self {
            program,
            command: command.to_vec(),
        })
    }

    /// One more client of it, on a process of its own.
    pub(crate) fn join(&self, home: &Home) -> Result<Daemon, Failure> {
        let (program, _) = Program::start(&self.command, &["acp"], home)?;
        Daemon::over(program)
    }

    /// The daemon's memory and CPU time now, its clients' not counted.
    pub(crate) fn sample(&self) -> Result<Sample, Failure> {
        self.program.sample()
    }
}

impl Drop for Served {
    fn drop(&mut self) {
        self.program.terminate();
    }
}

impl Daemon {
    /// Starts `command` (the daemon's program and any arguments before `acp`) in `home`, and
    /// gives it with the moment it was spawned.
    pub(crate) fn spawn(command: &[OsString], home: &Home) -> Result<(Self, Instant), Failure> {
        let (program, started) = Program::start(command, &["acp", "--embedded"], home)?;
        Ok((Self::over(program)?, started))
    }

    /// The conversation on `program`'s stdio.
    fn over(mut program: Program) -> Result<Self, Failure> {
        let child = program.child()?;
        let stdin = child.stdin.take();
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| Failure::new("no stdout"))?;
        let (send, lines) = sync_channel(QUEUE);
        std::thread::Builder::new()
            .name("daemon-stdout".into())
            .spawn(move || {
                for line in BufReader::with_capacity(1 << 20, stdout).lines() {
                    let Ok(line) = line else { break };
                    let at = SystemTime::now();
                    // A line that is not JSON is the daemon's fault; the bench's wait then
                    // fails on the message it never got.
                    let Ok(message) = serde_json::from_str::<Value>(&line) else {
                        continue;
                    };
                    if send.send(Heard { at, message }).is_err() {
                        break;
                    }
                }
            })
            .map_err(|e| Failure::io("reader thread", &e))?;
        Ok(Self {
            stdin,
            lines,
            next_id: 1,
            program,
        })
    }

    /// Sends a request and gives its id; the answer is waited for with [`Daemon::answer`].
    pub(crate) fn send(&mut self, method: &str, params: &Value) -> Result<u64, Failure> {
        let id = self.next_id;
        self.next_id += 1;
        let message = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        let stdin = self
            .stdin
            .as_mut()
            .ok_or_else(|| Failure::new("stdin closed"))?;
        writeln!(stdin, "{message}").map_err(|e| self.program.ended(&e.to_string()))?;
        Ok(id)
    }

    /// Sends a request and waits for its answer, which must be a result.
    pub(crate) fn request(&mut self, method: &str, params: &Value) -> Result<Value, Failure> {
        let id = self.send(method, params)?;
        self.answer(id, method)
    }

    /// Waits for the answer to request `id`; an error answer fails the run.
    pub(crate) fn answer(&mut self, id: u64, method: &str) -> Result<Value, Failure> {
        let answer = self
            .wait(|message| message.get("id") == Some(&json!(id)))
            .map_err(|f| f.during(method))?;
        match answer.get("result") {
            Some(result) => Ok(result.clone()),
            None => Err(Failure::new(format!("{method} failed: {answer}"))),
        }
    }

    /// Waits for the next message `wanted` takes; the ones before it are dropped.
    pub(crate) fn wait(
        &mut self,
        mut wanted: impl FnMut(&Value) -> bool,
    ) -> Result<Value, Failure> {
        loop {
            let heard = self.next()?;
            if wanted(&heard.message) {
                return Ok(heard.message);
            }
        }
    }

    /// The next message, whatever it is, and when it was read.
    pub(crate) fn next(&mut self) -> Result<Heard, Failure> {
        self.lines
            .recv_timeout(ANSWER_WITHIN)
            .map_err(|error| match error {
                RecvTimeoutError::Timeout => self.program.ended("no answer in time"),
                RecvTimeoutError::Disconnected => self.program.ended("stdout closed"),
            })
    }

    /// Lets `span` pass with nothing asked of the daemon, and gives the messages it sent
    /// meanwhile, each by its method (an idle daemon sends none).
    pub(crate) fn quiet(&mut self, span: Duration) -> Result<Vec<String>, Failure> {
        let until = Instant::now() + span;
        let mut heard = Vec::new();
        loop {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Ok(heard);
            }
            match self.lines.recv_timeout(left) {
                Ok(Heard { message, .. }) => {
                    heard.push(message["method"].as_str().unwrap_or("?").to_owned());
                }
                Err(RecvTimeoutError::Timeout) => return Ok(heard),
                Err(RecvTimeoutError::Disconnected) => {
                    return Err(self.program.ended("stdout closed"));
                }
            }
        }
    }

    /// The process's resident memory and CPU time now, as `ps` reads them.
    pub(crate) fn sample(&self) -> Result<Sample, Failure> {
        self.program.sample()
    }
}
