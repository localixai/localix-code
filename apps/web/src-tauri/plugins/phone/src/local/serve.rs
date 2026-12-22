//! The programs a server runs under proot, as processes of the app: one run to its end with its
//! output told line by line (a step: npm, `localixd devices add`), and `localixd serve`, kept
//! running in a process group of its own, whose log says when it listens and whose end is told
//! once. Nothing here waits on a timer except the one grace a stop gives before it kills.

use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Condvar, Mutex, OnceLock, PoisonError};
use std::thread;
use std::time::Duration;

use rustix::process::{Pid, Signal, kill_process_group};

use super::guest::plain;
use super::proot;

/// The most of a serve's log kept on the phone.
const LOG_LIMIT: u64 = 2 * 1024 * 1024;

/// How long a stopped server has to end before its group is killed.
const GRACE: Duration = Duration::from_secs(5);

/// Whether a process group was reaped, and the word of it.
type Reaped = Arc<(Mutex<bool>, Condvar)>;

/// Active process groups, notified as soon as `child.wait()` reaps them so a pending `stop`
/// cancels its `SIGKILL` escalation instead of signaling a recycled PID.
type AliveMap = HashMap<u32, Reaped>;

fn alive() -> &'static Mutex<AliveMap> {
    static ALIVE: OnceLock<Mutex<AliveMap>> = OnceLock::new();
    ALIVE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// A program of process group `pid` runs: [`stop`] reaches it until it is [`reaped`].
fn watched(pid: u32) -> Reaped {
    let done = Reaped::default();
    alive()
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .insert(pid, Arc::clone(&done));
    done
}

/// The program was waited for: its number may be another's from now on.
fn reaped(pid: u32, done: &Reaped) {
    alive()
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .remove(&pid);
    *done.0.lock().unwrap_or_else(PoisonError::into_inner) = true;
    done.1.notify_all();
}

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

/// Runs `command` to its end, telling `begun` its process group (which [`stop`] ends) and `line`
/// each line it writes.
pub fn run(
    command: &proot::Command,
    begun: &mut dyn FnMut(u32),
    line: &mut dyn FnMut(&str),
) -> io::Result<Ran> {
    let mut child = spawned(command, Stdio::null())?;
    let done = watched(child.id());
    begun(child.id());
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
    let status = child.wait();
    reaped(child.id(), &done);
    Ok(Ran {
        status: status?,
        said: said.into(),
    })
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
    // Open the log before spawning so an unwritable path never orphans a running proot process.
    let mut file = fs::File::create(log)?;
    let mut child = spawned(command, Stdio::null())?;
    let pid = child.id();
    let done = watched(pid);
    let (ready, said) = mpsc::channel();
    let tail = Arc::new(Mutex::new(VecDeque::<String>::new()));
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
        reaped(pid, &done);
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

/// Asks a process group to end, and kills what is left of it after the grace unless it has already
/// been reaped.
pub fn stop(pid: u32) {
    let Some(group) = i32::try_from(pid).ok().and_then(Pid::from_raw) else {
        return;
    };
    let Some(done) = alive()
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .get(&pid)
        .cloned()
    else {
        return;
    };
    let _ended = kill_process_group(group, Signal::TERM);
    thread::spawn(move || {
        let exited = done.0.lock().unwrap_or_else(PoisonError::into_inner);
        let (exited, _) = done
            .1
            .wait_timeout_while(exited, GRACE, |done| !*done)
            .unwrap_or_else(PoisonError::into_inner);
        if !*exited {
            let _ended = kill_process_group(group, Signal::KILL);
        }
    });
}
