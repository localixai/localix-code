//! A plain program for the process and terminal contract suites (AGENTS.md R6, LS-CORE-4): what
//! a shell script did there, written once in Rust so the same suite runs on every system.
//!
//! - `say <text> <code>`: prints `text` and a newline, then exits with `code`;
//! - `print <text> <code>`: prints `text` as it is, its `\e`, `\r`, `\n` and `\\` read as
//!   the bytes they name (as `printf` reads them), with no newline of its own, then exits with
//!   `code`: a terminal's program that writes the same bytes on every system;
//! - `hex <text>`: makes its terminal's input raw (no echo; on Windows the terminal's own
//!   sequences), prints `text` as `print` does, reads one line and prints it in hex, exits 0: a
//!   terminal's program that shows a client's input as it reached it, on every system;
//! - `flood`: prints `y` lines until its output is closed;
//! - `echo`: prints `ready`, reads one line, prints `got:<line>.`, exits 0;
//! - `wait`: prints `up` and waits until it is ended;
//! - `tree`: starts `test-program wait` as its child, holding the same output, prints
//!   `child:<pid>.` and waits until it is ended: the output ends only once both are gone, so a
//!   stop is seen to reach what a program started.

use std::io::{BufRead as _, Read as _, Write as _};
use std::process::ExitCode;

const USAGE: &str = "usage: test-program say <text> <code> | print <text> <code> | hex <text> | flood | echo | wait | tree";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let words: Vec<&str> = args.iter().map(String::as_str).collect();
    let done = match words.as_slice() {
        ["say", text, code] => return say(text, code),
        ["print", text, code] => return print(text, code),
        ["hex", text] => hex(text),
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

/// `text` with its escapes read as the bytes they name.
fn unescaped(text: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(text.len());
    let mut bytes = text.bytes();
    while let Some(byte) = bytes.next() {
        if byte != b'\\' {
            out.push(byte);
            continue;
        }
        match bytes.next() {
            Some(b'e') => out.push(0x1b),
            Some(b'r') => out.push(b'\r'),
            Some(b'n') => out.push(b'\n'),
            Some(other) => out.push(other),
            None => out.push(b'\\'),
        }
    }
    out
}

fn print(text: &str, code: &str) -> ExitCode {
    let Ok(code) = code.parse::<u8>() else {
        return ExitCode::FAILURE;
    };
    let mut out = std::io::stdout().lock();
    if out
        .write_all(&unescaped(text))
        .and_then(|()| out.flush())
        .is_err()
    {
        return ExitCode::FAILURE;
    }
    ExitCode::from(code)
}

fn hex(text: &str) -> std::io::Result<()> {
    localixd_testkit::terminal::raw_input()?;
    let mut out = std::io::stdout().lock();
    out.write_all(&unescaped(text))?;
    out.flush()?;
    let (mut line, mut byte) = (Vec::new(), [0_u8; 1]);
    let mut input = std::io::stdin().lock();
    while input.read(&mut byte)? == 1 && !matches!(byte[0], b'\r' | b'\n') {
        line.push(byte[0]);
    }
    for byte in line {
        write!(out, "{byte:02x}")?;
    }
    out.flush()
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
