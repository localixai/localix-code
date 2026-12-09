//! [`Processes`] on Windows: a process is asked to end by connecting to the pipe it listens on for
//! that (`\\.\pipe\localixd-stop-<pid>`, its user's alone, served while it waits); this one hears
//! that, Ctrl-C, Ctrl-Break, its console closing and the system shutting down (tokio's handlers).
//! The table is sysinfo's, read off the runtime's threads: each process's id, as its own tree
//! (Windows has no groups that outlive their leader), and its start in seconds since the epoch.

use std::ffi::{OsStr, OsString};
use std::future::Future;
use std::io;

use localixd_os::windows::pipe::{self, Way};
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
use tokio::signal::windows::{ctrl_break, ctrl_c, ctrl_close, ctrl_shutdown};

use super::Windows;
use crate::os::Processes;
use crate::table::Row;

/// The pipe the process `pid` hears a stop on.
fn stop_pipe(pid: u32) -> String {
    format!(r"\\.\pipe\localixd-stop-{pid}")
}

/// Waits for `event`, forever when there is none to wait for.
async fn or_never(event: Option<impl Future<Output = ()>>) {
    match event {
        Some(event) => event.await,
        None => std::future::pending().await,
    }
}

/// The table, read once, of the processes `pids` names, or all when none.
fn read(pids: Option<&[u32]>) -> Option<Vec<Row>> {
    let mut system = System::new().ok()?;
    let which: Vec<sysinfo::Pid> = pids
        .into_iter()
        .flatten()
        .map(|pid| sysinfo::Pid::from_u32(*pid))
        .collect();
    let update = if pids.is_some() {
        ProcessesToUpdate::Some(&which)
    } else {
        ProcessesToUpdate::All
    };
    system.refresh_processes_specifics(update, true, ProcessRefreshKind::nothing());
    let rows = system.processes().values().map(|process| {
        let pid = process.pid().as_u32();
        Row {
            pid,
            group: pid,
            started: process.start_time().to_string(),
        }
    });
    Some(rows.collect())
}

impl Processes for Windows {
    /// Windows has no `exec`: a process cannot become another program in place.
    const REPLACES_SELF: bool = false;

    fn replace_self(_program: &OsStr, _args: &[OsString]) -> io::Error {
        io::Error::new(
            io::ErrorKind::Unsupported,
            "Windows cannot run another program in this process",
        )
    }

    fn ask_to_end(pid: u32) -> io::Result<()> {
        pipe::knock(&stop_pipe(pid))
    }

    async fn asked_to_end() -> bool {
        let stop = pipe::serve(&stop_pipe(std::process::id()), true, Way::In).ok();
        let (interrupt, broken) = (ctrl_c().ok(), ctrl_break().ok());
        let (closed, shutdown) = (ctrl_close().ok(), ctrl_shutdown().ok());
        if stop.is_none()
            && interrupt.is_none()
            && broken.is_none()
            && closed.is_none()
            && shutdown.is_none()
        {
            return false;
        }
        let knocked = stop
            .as_ref()
            .map(|stop| async { drop(stop.connect().await) });
        let (mut interrupt, mut broken, mut closed, mut shutdown) =
            (interrupt, broken, closed, shutdown);
        let interrupt = interrupt.as_mut().map(|signal| async {
            signal.recv().await;
        });
        let broken = broken.as_mut().map(|signal| async {
            signal.recv().await;
        });
        let closed = closed.as_mut().map(|signal| async {
            signal.recv().await;
        });
        let shutdown = shutdown.as_mut().map(|signal| async {
            signal.recv().await;
        });
        tokio::select! {
            () = or_never(knocked) => {}
            () = or_never(interrupt) => {}
            () = or_never(broken) => {}
            () = or_never(closed) => {}
            () = or_never(shutdown) => {}
        }
        true
    }

    async fn everything() -> Option<Vec<Row>> {
        tokio::task::spawn_blocking(|| read(None))
            .await
            .ok()
            .flatten()
    }

    async fn these(pids: &[u32]) -> Option<Vec<Row>> {
        let pids = pids.to_vec();
        tokio::task::spawn_blocking(move || read(Some(&pids)))
            .await
            .ok()
            .flatten()
    }
}
