//! A plain program for the process and terminal contract suites (AGENTS.md R6, LS-CORE-4): what
//! a shell script did there, written once in Rust so the same suite runs on every system.
//!
//! - `say <text> <code>`: prints `text` and a newline, then exits with `code`;
//! - `flood`: prints `y` lines until its output is closed;
//! - `echo`: prints `ready`, reads one line, prints `got:<line>.`, exits 0;
//! - `wait`: prints `up` and waits until it is ended;
//! - `tree`: starts `test-program wait` as its child, holding the same output, prints
//!   `child:<pid>.` and waits until it is ended: the output ends only once both are gone, so a
//!   stop is seen to reach what a program started.

use std::io::{BufRead as _, Write as _};
use std::process::ExitCode;

const USAGE: &str = "usage: test-program say <text> <code> | flood | echo | wait | tree";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let words: Vec<&str> = args.iter().map(String::as_str).collect();
    let done = match words.as_slice() {
        ["say", text, code] => return say(text, code),
        ["flood"] => flood(),
        ["echo"] => echo(),
        ["wait"] => said("up").and_then(|()| -> std::io::Result<()> { wait() }),
        ["tree"] => tree(),
        _ => Err(std::io::Error::other(USAGE)),
    };
    match done {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            drop(writeln!(std::io::stderr(), "test-program: {error}"));
            ExitCode::FAILURE
        }
    }
}

/// `line` and a newline, written at once.
fn said(line: &str) -> std::io::Result<()> {
    let mut out = std::io::stdout().lock();
    writeln!(out, "{line}")?;
    out.flush()
}

fn say(text: &str, code: &str) -> ExitCode {
    let Ok(code) = code.parse::<u8>() else {
        return ExitCode::FAILURE;
    };
    if said(text).is_err() {
        return ExitCode::FAILURE;
    }
    ExitCode::from(code)
}

/// `y` lines until the output is closed (the reader took what it wanted).
fn flood() -> std::io::Result<()> {
    let mut out = std::io::stdout().lock();
    loop {
        if out.write_all(b"y\n").is_err() {
            return Ok(());
        }
    }
}

fn echo() -> std::io::Result<()> {
    said("ready")?;
    let mut line = String::new();
    std::io::stdin().lock().read_line(&mut line)?;
    said(&format!("got:{}.", line.trim_end()))
}

/// Waits until it is ended from outside: nothing wakes a parked thread here.
fn wait() -> ! {
    loop {
        std::thread::park();
    }
}

fn tree() -> std::io::Result<()> {
    let program = std::env::current_exe()?;
    let child = std::process::Command::new(program).arg("wait").spawn()?;
    said(&format!("child:{}.", child.id()))?;
    wait()
}
