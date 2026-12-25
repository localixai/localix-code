//! The program that runs the machine's devices, `twin`, spoken to as a person's script would: its
//! commands with `--json`, one answer each, and `twin view`, which carries a screen on its standard
//! output and what a person does on its input. Which program it is, the person's own or the one this
//! daemon downloaded, is looked for at each use ([`pinned`]), so one installed a moment ago is found;
//! not found is an answer (`missing`), never an error. A device's name comes parsed (`ScreenId`), so it is never an
//! option of the program (S3). A screen seen on this machine goes through a loopback port opened for
//! that one view ([`Door`]).

mod acts;
mod door;
mod pinned;
mod rows;
#[cfg(all(test, unix))]
#[allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "test code: a broken fixture is the test's failure"
)]
mod script_tests;

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::Duration;

use localixd_contracts::ext::screens::{ScreenId, Screens, TwinState};
use localixd_contracts::wire::{Count, Open};
use localixd_core::ScreensAnswer;
use localixd_process::{Finished, Launch, Launched, Life, Program, Run};
use serde::Deserialize;
use tokio::process::{ChildStdin, ChildStdout};

use crate::progress::Progress;

pub use door::Door;
use pinned::{Found, Pin, runs_here};
use rows::{Row, rows};

/// How long the list may take: it reads files and asks which runners live.
const LIST_WITHIN: Duration = Duration::from_secs(10);
/// The most of an answer read: a device is under a kilobyte.
const ANSWER_BYTES: usize = 4 * 1024 * 1024;
/// How much of what it says of itself is kept, to say why it ended.
const LAST_LINES: usize = 4;
/// Said where the program is not there.
const MISSING: &str = "twin is not installed on this computer";
/// Said where the person's own is too old.
const OLD: &str = "the twin on this computer is too old";
/// Said where there is none to have.
const ELSEWHERE: &str = "twin needs a Mac with Apple silicon";

/// The program, as the daemon's environment and folder have it.
#[derive(Debug, Clone)]
pub struct Twin {
    env: BTreeMap<String, String>,
    /// The daemon's folder, where its own is kept.
    home: PathBuf,
}

/// A device's screen: what the program writes and reads, and its life. Dropping the life ends it.
#[derive(Debug)]
pub struct View {
    /// What a viewer sends.
    pub input: ChildStdin,
    /// What the screen sends.
    pub output: ChildStdout,
    /// The process.
    pub life: Life,
}

/// How a command that failed says why.
#[derive(Deserialize)]
struct Failure {
    error: Said,
}

#[derive(Deserialize)]
struct Said {
    message: String,
}

impl Twin {
    /// The program as `env` finds it, or as the daemon whose folder is `home` keeps it.
    #[must_use]
    pub const fn new(env: BTreeMap<String, String>, home: PathBuf) -> Self {
        Self { env, home }
    }

    /// The program to run now.
    async fn found(&self) -> Result<PathBuf, String> {
        match self.look().await {
            Found::Here(program) => Ok(program),
            Found::Old => Err(OLD.to_owned()),
            Found::Missing => Err(MISSING.to_owned()),
        }
    }

    async fn look(&self) -> Found {
        match Pin::of(&self.env) {
            Some(pin) => pin.find(&self.env, &self.home).await,
            None => Found::Missing,
        }
    }

    /// One command's answer; its own words, or ours, when it gave none.
    async fn ask(&self, args: &[&str], within: Duration) -> Result<Vec<u8>, String> {
        let found = self.found().await?;
        let program = Program::new(found).args(args).args(["--json"]);
        let run = Run::new(program.env(&self.env))
            .limit(ANSWER_BYTES)
            .deadline(within);
        let output = localixd_process::run(&run)
            .await
            .map_err(|error| error.to_string())?;
        if let Ok(failure) = serde_json::from_slice::<Failure>(&output.stdout) {
            return Err(failure.error.message);
        }
        match output.ended {
            localixd_process::Ended::Exit(localixd_process::Exit::Code(0)) => Ok(output.stdout),
            localixd_process::Ended::Exit(_) => Err("twin ended with no answer".to_owned()),
            localixd_process::Ended::TimedOut => Err("twin did not answer in time".to_owned()),
        }
    }

    async fn rows(&self) -> Result<Vec<Row>, String> {
        rows(&self.ask(&["list"], LIST_WITHIN).await?)
    }

    /// The devices as they are now.
    pub async fn list(&self) -> ScreensAnswer {
        let bare = |twin: TwinState| Screens {
            devices: Vec::new(),
            twin: Open::Known(twin),
            received: None,
            size: None,
            meta: None,
        };
        let to_come = |twin: TwinState| Screens {
            size: Pin::of(&self.env)
                .and_then(|pin| pin.size())
                .map(Count::capped),
            ..bare(twin)
        };
        let listed = match self.look().await {
            Found::Here(_) => match self.rows().await {
                Ok(rows) => Screens {
                    devices: rows.into_iter().filter_map(Row::device).collect(),
                    ..bare(TwinState::Here)
                },
                Err(why) => return ScreensAnswer::Failed(why),
            },
            Found::Old => to_come(TwinState::Old),
            Found::Missing if runs_here() => to_come(TwinState::Missing),
            Found::Missing => bare(TwinState::Unavailable),
        };
        ScreensAnswer::Listed(Box::new(listed))
    }

    /// Downloads the program into the daemon's folder, its bytes counted by `progress`; the devices
    /// once it is there. One that is there already is not downloaded again.
    pub async fn install(&self, progress: &Progress) -> ScreensAnswer {
        if matches!(self.look().await, Found::Here(_)) {
            return self.list().await;
        }
        if !runs_here() {
            return ScreensAnswer::Refused(ELSEWHERE.to_owned());
        }
        let Some(pin) = Pin::of(&self.env) else {
            return ScreensAnswer::Failed("which twin to download is not readable".to_owned());
        };
        match pin.install(&self.home, progress).await {
            Ok(()) => self.list().await,
            Err(why) => ScreensAnswer::Refused(why),
        }
    }

    /// The live screen of a device, one process a viewer.
    ///
    /// # Errors
    /// Why it was not started, in words for a person.
    pub async fn view(&self, id: &ScreenId) -> Result<View, String> {
        let found = self.found().await?;
        let program = Program::new(found)
            .args(["view", id.as_str()])
            .env(&self.env);
        let Launched {
            stdin,
            stdout,
            life,
        } = localixd_process::launch(&Launch::new(program).lines(LAST_LINES))
            .await
            .map_err(|error| error.to_string())?;
        Ok(View {
            input: stdin,
            output: stdout,
            life,
        })
    }
}

/// Why a view ended before it showed anything: the program's last line, without its own name.
#[must_use]
pub fn why_ended(finished: Option<&Finished>) -> String {
    let said = finished.map_or("", |finished| finished.stderr.as_str());
    let last = said.lines().rfind(|line| !line.trim().is_empty());
    let last = last.map(|line| line.trim().trim_start_matches("twin: "));
    // `not_found: no twin named x`: the code is the program's, the words are a person's.
    let words = last.map(|line| match line.split_once(": ") {
        Some((code, words)) if code.bytes().all(|b| b.is_ascii_lowercase() || b == b'_') => words,
        _ => line,
    });
    words
        .unwrap_or("the screen ended before it began")
        .to_owned()
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use super::*;
    use localixd_process::Exit;

    #[test]
    fn why_a_view_ended_is_its_last_words() {
        let ended = |stderr: &str| {
            why_ended(Some(&Finished {
                exit: Exit::Code(3),
                stopped: false,
                stderr: stderr.to_owned(),
            }))
        };
        assert_eq!(
            ended("warming\ntwin: not_found: no twin named x\n\n"),
            "no twin named x"
        );
        assert_eq!(ended("Oops: it broke"), "Oops: it broke");
        assert_eq!(ended(""), "the screen ended before it began");
    }
}
