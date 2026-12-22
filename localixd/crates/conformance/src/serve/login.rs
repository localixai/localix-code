//! `localixd login --code` as a person runs it against a `serve` that runs: approved at the fake
//! issuer, then followed while the machine joins its account's devices (`docs/trust.md`): the
//! account's first device at once, another after a device of the account approves its code, or
//! at once with an enrolment key.

use super::{WITHIN, command, line};
use crate::ending::{ended_within, thread};
use crate::issuer::Served;
use crate::{Failure, Home};
use std::io::{BufRead, BufReader, Read as _};
use std::path::Path;
use std::process::{Child, Stdio};
use std::sync::mpsc::{Receiver, sync_channel};
use std::thread::JoinHandle;

/// A `login` signed in at the issuer, still running while the machine joins.
#[derive(Debug)]
pub struct Login {
    child: Child,
    lines: Receiver<String>,
    errors: Option<JoinHandle<String>>,
    heard: Vec<String>,
}

impl Login {
    /// Starts `localixd login --code <extra>` in `home` with `env` set, approves it at `issuer`
    /// and waits until it says it signed in.
    ///
    /// # Errors
    /// A [`Failure`] quoting what it printed when it did not sign in within 30 s.
    pub fn start(
        binary: &Path,
        home: &Home,
        issuer: &Served,
        given: (&[&str], &[(&str, &str)]),
    ) -> Result<Self, Failure> {
        let mut login = Self::begun(binary, home, given)?;
        let code = login.sign_in_code();
        if let Some(code) = &code {
            issuer.approve(code);
        }
        let signed =
            code.and_then(|_| login.next(|line| line.starts_with("Signed in as ").then_some(())));
        if signed.is_none() {
            let ended = login.ended()?;
            return Err(Failure(format!("login ended {ended:?}")));
        }
        Ok(login)
    }

    /// Starts `localixd login --code <extra>` in `home` and kills it as it says its code, which is
    /// approved at `issuer` only then: a dropped ssh, after which `serve` finishes the sign-in
    /// alone.
    ///
    /// # Errors
    /// A [`Failure`] when it said no code within 30 s, or could not be killed.
    pub fn cut(binary: &Path, home: &Home, issuer: &Served, extra: &[&str]) -> Result<(), Failure> {
        let mut login = Self::begun(binary, home, (extra, &[]))?;
        let Some(code) = login.sign_in_code() else {
            let ended = login.ended()?;
            return Err(Failure(format!("login ended {ended:?}")));
        };
        crate::ending::kill_now(login.child.id())
            .map_err(|error| Failure(format!("login: {error}")))?;
        login.ended()?;
        issuer.approve(&code);
        Ok(())
    }

    /// The code it says to type at the issuer; none when it said none within 30 s.
    fn sign_in_code(&mut self) -> Option<String> {
        self.next(|line| line.strip_prefix("and enter the code ").map(str::to_owned))
    }

    /// `localixd login --code <extra>` started in `home` with `env` set, its lines read.
    fn begun(
        binary: &Path,
        home: &Home,
        (extra, env): (&[&str], &[(&str, &str)]),
    ) -> Result<Self, Failure> {
        let mut login = command(binary, home);
        login.args(["login", "--code"]).args(extra);
        for (name, value) in env {
            login.env(name, value);
        }
        let mut child = login
            .env("LOCALIXD_LOG", "warn")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|error| Failure(format!("login did not start: {error}")))?;
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let (said, lines) = sync_channel(64);
        let reading = move || {
            let lines = (stdout.map(BufReader::new).into_iter()).flat_map(BufRead::lines);
            for line in lines {
                let Ok(line) = line else { break };
                if said.send(line).is_err() {
                    break;
                }
            }
        };
        thread("login-lines", reading)?;
        let errors = thread("login-errors", move || {
            let mut text = String::new();
            // What could not be read is left out of the failure's words.
            let _read = stderr.map(|mut stderr| stderr.read_to_string(&mut text));
            text
        })?;
        Ok(Self {
            child,
            lines,
            errors: Some(errors),
            heard: Vec::new(),
        })
    }

    /// Every line it printed so far.
    #[must_use]
    pub fn heard(&self) -> &[String] {
        &self.heard
    }

    /// The next line `pick` takes something from, within 30 s.
    pub fn next<T>(&mut self, pick: impl Fn(&str) -> Option<T>) -> Option<T> {
        line(&self.lines, &mut self.heard, pick)
    }

    /// The code it shows for a device of the account to type, its digits alone.
    ///
    /// # Errors
    /// A [`Failure`] quoting what it printed when no code came within 30 s.
    pub fn code(&mut self) -> Result<String, Failure> {
        let code = self.next(|line| {
            let shown = line.strip_prefix("The code: ")?;
            Some(
                shown
                    .chars()
                    .filter(char::is_ascii_digit)
                    .collect::<String>(),
            )
        });
        code.ok_or_else(|| Failure(format!("no code shown: {:?}", self.heard)))
    }

    /// Waits for it to end: its exit code, every line it printed, and what it said on stderr.
    ///
    /// # Errors
    /// A [`Failure`] when it did not end within 30 s.
    pub fn ended(mut self) -> Result<Ended, Failure> {
        let status = ended_within(self.child, WITHIN, |mut child| child.wait())
            .ok_or_else(|| Failure(format!("login did not end: {:?}", self.heard)))?;
        let status = status.map_err(|error| Failure(format!("login: {error}")))?;
        // The reader ends with the pipe, so what is left is everything after the last line read.
        self.heard.extend(self.lines.iter());
        let errors = self.errors.take().and_then(|errors| errors.join().ok());
        Ok(Ended {
            code: status.code(),
            said: self.heard,
            errors: errors.unwrap_or_default(),
        })
    }
}

/// How a `login` ended.
#[derive(Debug)]
pub struct Ended {
    /// Its exit code; none when a signal ended it.
    pub code: Option<i32>,
    /// Every line it printed on stdout.
    pub said: Vec<String>,
    /// What it printed on stderr.
    pub errors: String,
}

/// `localixd login --code` in `home`, whose `serve` runs, approved at `issuer` as the person
/// approves it on another device: done once it signed in and the machine joined its account's
/// devices on its own (the account's first, or one an enrolment key in `LOCALIXD_ENROLL_KEY`
/// let in).
///
/// # Errors
/// A [`Failure`] quoting what it printed when it did not end well within 30 s.
pub fn sign_in(binary: &Path, home: &Home, issuer: &Served) -> Result<(), Failure> {
    let ended = Login::start(binary, home, issuer, (&[], &[]))?.ended()?;
    if ended.code == Some(0) {
        Ok(())
    } else {
        Err(Failure(format!("login --code ended {ended:?}")))
    }
}
