//! [`Processes`] on Unix: a process is asked to end by SIGTERM, this one hears SIGTERM and SIGINT
//! (tokio's handlers) and becomes another program by `exec`, and the table is read from `/proc` on Linux (`proc.rs`) and from `ps`
//! elsewhere (macOS), run through this crate (no `unsafe`, P5) with the locale and the zone
//! fixed, so a start time reads the same in every run.

use std::ffi::{OsStr, OsString};
use std::io;
use std::os::unix::process::CommandExt as _;

use rustix::process::{Pid, Signal, kill_process};
use tokio::signal::unix::{SignalKind, signal};

use super::{Unix, proc};
use crate::os::Processes;
use crate::program::{Exit, Program};
use crate::run::{Ended, Run};
use crate::table::Row;

impl Processes for Unix {
    const REPLACES_SELF: bool = true;

    fn replace_self(program: &OsStr, args: &[OsString]) -> io::Error {
        std::process::Command::new(program).args(args).exec()
    }

    fn ask_to_end(pid: u32) -> io::Result<()> {
        let target = i32::try_from(pid)
            .ok()
            .and_then(Pid::from_raw)
            .ok_or_else(|| io::Error::from(io::ErrorKind::InvalidInput))?;
        kill_process(target, Signal::TERM).map_err(io::Error::from)
    }

    async fn asked_to_end() -> bool {
        let (Ok(mut term), Ok(mut int)) = (
            signal(SignalKind::terminate()),
            signal(SignalKind::interrupt()),
        ) else {
            return false;
        };
        tokio::select! {
            _ = term.recv() => {}
            _ = int.recv() => {}
        }
        true
    }

    async fn everything() -> Option<Vec<Row>> {
        if cfg!(target_os = "linux") {
            return proc::everything().await;
        }
        listed(&["-A", "-o", "pid=,pgid=,lstart="]).await
    }

    async fn these(pids: &[u32]) -> Option<Vec<Row>> {
        if pids.is_empty() {
            return Some(Vec::new());
        }
        if cfg!(target_os = "linux") {
            return proc::these(pids).await;
        }
        let pids: Vec<String> = pids.iter().map(u32::to_string).collect();
        let pids = pids.join(",");
        listed(&["-o", "pid=,pgid=,lstart=", "-p", pids.as_str()]).await
    }
}

async fn listed(args: &[&str]) -> Option<Vec<Row>> {
    let program = Program::new("/bin/ps")
        .args(args)
        .env([("LC_ALL", "C"), ("TZ", "UTC")]);
    let printed = crate::run::run(&Run::new(program)).await.ok()?;
    match printed.ended {
        // `ps -p` of ids that are all gone ends 1 with nothing listed: an empty table.
        Ended::Exit(Exit::Code(0 | 1)) => Some(parse(&String::from_utf8_lossy(&printed.stdout))),
        Ended::Exit(Exit::Code(_) | Exit::Killed(_)) | Ended::TimedOut => None,
    }
}

/// The rows of `ps -o pid=,pgid=,lstart=`: two numbers, then the start time, its spaces made one
/// (macOS pads a day under 10). A line that is not one is skipped.
fn parse(text: &str) -> Vec<Row> {
    let rows = text.lines().filter_map(|line| {
        let mut words = line.split_whitespace();
        let pid = words.next()?.parse().ok()?;
        let group = words.next()?.parse().ok()?;
        let started = words.collect::<Vec<_>>().join(" ");
        (!started.is_empty()).then_some(Row {
            pid,
            group,
            started,
        })
    });
    rows.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const PRINTED: &str = "    1     1 Sat Nov  7 13:02:02 2026\n\
                           \x20 200   200 Sat Nov 28 10:00:00 2026    \n\
                           not a row\n";

    #[test]
    fn a_row_is_two_ids_and_a_start_time_with_its_spaces_made_one() {
        let rows = parse(PRINTED);
        assert_eq!(rows.len(), 2);
        assert_eq!(
            rows.first(),
            Some(&Row {
                pid: 1,
                group: 1,
                started: "Sat Nov 7 13:02:02 2026".to_owned()
            })
        );
    }
}
