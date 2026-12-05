//! The programs a server runs under proot, as processes of the app: one run to its end with its
//! output told line by line (a step: npm, `localixd devices add`), and `localixd serve`, kept
//! running in a process group of its own, whose log says when it listens and whose end is told
//! once. Nothing here waits on a timer except the one grace a stop gives before it kills.

use std::collections::VecDeque;
use std::fs;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::{Child, ChildStdin, Command, ExitStatus, Stdio};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use rustix::process::{Pid, Signal, kill_process_group};

use super::guest::plain;
use super::proot;

/// The most of a serve's log kept on the phone.
const LOG_LIMIT: u64 = 2 * 1024 * 1024;

/// How long a stopped server has to end before its group is killed.
const GRACE: Duration = Duration::from_secs(5);

fn spawned(command: &proot::Command, stdin: Stdio) -> io::Result<Child> {
    Command::new(&command.program)
        .args(&command.args)
        .env_clear()
        .envs(command.env.iter().map(|(n, v)| (n, v)))
        .stdin(stdin)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0)
        .spawn()
}

/// Reads `from` line by line into `to`, terminal codes taken out.
fn pump(from: impl Read + Send + 'static, to: Sender<String>) {
    thread::spawn(move || {
        for line in BufReader::new(from).lines() {
            let Ok(line) = line else { break };
            if to.send(plain(&line)).is_err() {
                break;
            }
        }
    });
}

/// What a program run to its end said and how it ended.
pub struct Ran {
    /// Its exit.
    pub status: ExitStatus,
    /// Its output and errors, the last 200 lines.
    pub said: Vec<String>,
}

impl Ran {
    /// Its last line that says something, for a failure's why.
    pub fn last(&self) -> String {
        self.said
            .iter()
            .rev()
            .find(|line| !line.trim().is_empty())
            .cloned()
            .unwrap_or_else(|| format!("it ended with {}", self.status))
    }
}

/// Runs `command` to its end, telling `line` each line it writes.
pub fn run(command: &proot::Command, line: &mut dyn FnMut(&str)) -> io::Result<Ran> {
    let mut child = spawned(command, Stdio::null())?;
    let (tx, rx) = mpsc::channel();
    if let Some(out) = child.stdout.take() {
        pump(out, tx.clone());
    }
    if let Some(err) = child.stderr.take() {
        pump(err, tx);
    }
    let mut said = VecDeque::new();
    for text in rx {
        line(&text);
        said.push_back(text);
        if said.len() > 200 {
            said.pop_front();
        }
    }
    let status = child.wait()?;
    Ok(Ran {
        status,
        said: said.into(),
    })
}

/// A running program with its input open: a sign-in, which may ask for a code.
pub struct Talking {
    /// Its process group's leader.
    pub pid: u32,
    /// Where a line the person types goes.
    pub stdin: ChildStdin,
}

/// Reads `from` as it comes, in pieces (a prompt may end with no newline), into `to`.
fn pieces(mut from: impl Read + Send + 'static, to: Sender<String>) {
    thread::spawn(move || {
        let mut buf = [0u8; 4096];
        while let Ok(n) = from.read(&mut buf) {
            if n == 0
                || to
                    .send(String::from_utf8_lossy(&buf[..n]).into_owned())
                    .is_err()
            {
                break;
            }
        }
    });
}

/// Starts `command` with its input open; `text` hears what it writes as it comes, `ended` its
/// end once (whether it succeeded).
pub fn talk(
    command: &proot::Command,
    text: impl Fn(String) + Send + 'static,
    ended: impl FnOnce(bool) + Send + 'static,
) -> io::Result<Talking> {
    let mut child = spawned(command, Stdio::piped())?;
    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| io::Error::other("no input"))?;
    let (tx, rx) = mpsc::channel();
    if let Some(out) = child.stdout.take() {
        pieces(out, tx.clone());
    }
    if let Some(err) = child.stderr.take() {
        pieces(err, tx);
    }
    let pid = child.id();
    thread::spawn(move || {
        for piece in rx {
            text(piece);
        }
        ended(child.wait().is_ok_and(|status| status.success()));
    });
    Ok(Talking { pid, stdin })
}

/// Writes a line to a talking program.
pub fn answer(stdin: &mut ChildStdin, text: &str) -> io::Result<()> {
    stdin.write_all(text.as_bytes())?;
    stdin.write_all(b"\n")?;
    stdin.flush()
}

/// What a starting serve says.
pub enum Said {
    /// It listens on its port.
    Listening,
    /// It ended before, with its last lines.
    Ended(String),
}

/// Starts `localixd serve`: its log is kept at `log`, `ready` hears when it listens or ends,
/// `ended` hears its end once, with its process group and the last line it wrote.
pub fn serve(
    command: &proot::Command,
    log: &Path,
    ended: impl FnOnce(u32, String) + Send + 'static,
) -> io::Result<(u32, Receiver<Said>)> {
    let mut child = spawned(command, Stdio::null())?;
    let pid = child.id();
    let (ready, said) = mpsc::channel();
    let tail = Arc::new(Mutex::new(VecDeque::<String>::new()));
    let mut file = fs::File::create(log)?;
    let stderr = child.stderr.take();
    let stdout = child.stdout.take();
    let listening = ready.clone();
    let kept = Arc::clone(&tail);
    let reader = thread::spawn(move || {
        let (tx, rx) = mpsc::channel();
        if let Some(out) = stdout {
            pump(out, tx.clone());
        }
        if let Some(err) = stderr {
            pump(err, tx);
        }
        let mut written = 0u64;
        for line in rx {
            if written < LOG_LIMIT {
                written += line.len() as u64 + 1;
                drop(writeln!(file, "{line}"));
            }
            if line.contains("\"event\":\"tcp.listening\"") {
                drop(listening.send(Said::Listening));
            }
            if let Ok(mut tail) = kept.lock() {
                tail.push_back(line);
                if tail.len() > 20 {
                    tail.pop_front();
                }
            }
        }
    });
    thread::spawn(move || {
        drop(child.wait());
        drop(reader.join());
        let last = tail
            .lock()
            .ok()
            .and_then(|tail| tail.iter().rev().find(|l| !l.trim().is_empty()).cloned())
            .unwrap_or_else(|| "localixd ended".to_owned());
        drop(ready.send(Said::Ended(last.clone())));
        ended(pid, last);
    });
    Ok((pid, said))
}

/// Asks a process group to end, and kills what is left of it after the grace.
pub fn stop(pid: u32) {
    let Some(group) = i32::try_from(pid).ok().and_then(Pid::from_raw) else {
        return;
    };
    let _ended = kill_process_group(group, Signal::TERM);
    thread::spawn(move || {
        thread::sleep(GRACE);
        let _ended = kill_process_group(group, Signal::KILL);
    });
}
