//! A harness process as the shell starts it, and what the shell says of one that could not start
//! or has ended: the core hears each as the same `HarnessEvent`s, whatever the process's way out.
//! The process lifecycle waits boundedly for `drive_harness` to drain trailing stdout frames and
//! deliver `Inbound::Closed` before sending `HarnessEvent::Ended`, so trailing v1 frames are never
//! dropped or misrouted and `Wires.harnesses` never leaks (D3, S6).

use std::time::Duration;

use localixd_core::{Ended, HarnessConn, HarnessEvent, Input, Level, Log, Spawn};
use localixd_process::{Exit, Finished, Launch, Launched, Program, Signal};
use localixd_transport::HARNESS_MESSAGE_BYTES;
use tokio::sync::oneshot;

use super::{Adapters, Harness, ToCore};
use crate::shell::Mail;

/// How long to wait for stdout EOF after the harness process exits (a grandchild may inherit it).
const DRAIN_AFTER_EXIT: Duration = Duration::from_secs(2);

impl Adapters {
    /// Starts a harness process in its own group and drives its pipes as ACP lines; its end
    /// comes back as mail (S3). Registers the wire and outbox immediately on the shell task so
    /// frames emitted in the same step (`initialize`) queue without stalling the shell during
    /// process spawn or Linux `ETXTBSY` retries (P2).
    pub(super) fn spawn(&mut self, spawn: Spawn) {
        let conn = spawn.conn;
        if spawn.argv.is_empty() {
            return self.not_started(conn, "an empty argv");
        }
        let (outbox, inbox) = localixd_acp::outbox();
        let (stop, stopped) = oneshot::channel::<()>();
        let (mailbox, log, groups) = (
            self.from_harnesses.post.clone(),
            self.log,
            self.groups.clone(),
        );
        self.wires.open_harness(conn);
        self.harnesses.insert(
            conn,
            Harness {
                toward: super::toward::Toward::new(outbox.clone()),
                stop: Some(stop),
            },
        );
        self.tasks.spawn(run_harness(
            spawn, outbox, inbox, stopped, mailbox, log, groups,
        ));
    }

    /// A harness that could not be started: the core hears it closed and ended directly via
    /// [`super::wire::Wires`] so the shell task never awaits its own mailbox (P2).
    pub(super) fn not_started(&mut self, conn: HarnessConn, why: &str) {
        self.log
            .write(&Log::new(Level::Warn, "harness.not_started").with("error", why));
        for event in [
            HarnessEvent::Closed,
            HarnessEvent::Ended(Ended {
                code: None,
                signal: None,
                stopped: false,
            }),
        ] {
            self.wires.push(Input::Harness(conn, event));
        }
    }
}

/// Launches a harness off the shell task, drives its ACP pipes, and reports its exit (S3, D3).
async fn run_harness(
    spawn: Spawn,
    outbox: localixd_acp::Outbox<localixd_contracts::frame::ToHarness>,
    inbox: localixd_acp::Inbox<localixd_contracts::frame::ToHarness>,
    mut stopped: oneshot::Receiver<()>,
    mailbox: super::Mailbox,
    log: crate::log::Logger,
    groups: crate::groups::Keeper,
) {
    let conn = spawn.conn;
    let Some((program, args)) = spawn.argv.split_first() else {
        return;
    };
    let started = Program::new(program).args(args).env(&spawn.env);
    let launch = Launch::new(started);
    let launched = tokio::select! {
        launched = localixd_process::launch(&launch) => launched,
        _ = &mut stopped => {
            send_not_started(&mailbox, conn).await;
            return;
        }
    };
    let Launched {
        stdin,
        stdout,
        life,
    } = match launched {
        Ok(launched) => launched,
        Err(error) => {
            log.write(
                &Log::new(Level::Warn, "harness.not_started").with("error", error.to_string()),
            );
            send_not_started(&mailbox, conn).await;
            return;
        }
    };
    let mut line = Log::new(Level::Info, "harness.started").with("harness", spawn.harness.as_str());
    if life.busy() > 0 {
        line = line.with("busy_tries", life.busy());
    }
    log.write(&line);
    groups.started(life.id()).await;
    let lines = localixd_transport::over(stdout, stdin, HARNESS_MESSAGE_BYTES);
    let deliver = ToCore {
        conn,
        mailbox: mailbox.clone(),
    };
    let pump = tokio::spawn(async move {
        if let Err(error) = localixd_acp::drive_harness(lines, deliver, inbox).await {
            log.write(&Log::new(Level::Warn, "harness.connection_failed").with("error", error));
        }
    });
    let group = life.id();
    let finished = life.run(async { drop(stopped.await) }).await;
    groups.ended(group).await;
    let ended = match finished {
        Ok(finished) => ended_of(&finished),
        Err(error) => {
            log.write(&Log::new(Level::Warn, "harness.wait_failed").with("error", error));
            Ended {
                code: None,
                signal: None,
                stopped: false,
            }
        }
    };
    // Let `drive_harness` drain final stdout frames and deliver `Inbound::Closed` before
    // `HarnessEvent::Ended` tears down the wire (D3, S6).
    if tokio::time::timeout(DRAIN_AFTER_EXIT, pump).await.is_err() {
        outbox.cut();
    }
    drop(
        mailbox
            .send(Mail::Input(Input::Harness(
                conn,
                HarnessEvent::Ended(ended),
            )))
            .await,
    );
}

async fn send_not_started(mailbox: &super::Mailbox, conn: HarnessConn) {
    for event in [
        HarnessEvent::Closed,
        HarnessEvent::Ended(Ended {
            code: None,
            signal: None,
            stopped: false,
        }),
    ] {
        drop(mailbox.send(Mail::Input(Input::Harness(conn, event))).await);
    }
}

/// How a harness process ended, as the core hears it.
pub(super) fn ended_of(finished: &Finished) -> Ended {
    let (code, signal) = match finished.exit {
        Exit::Code(code) => (Some(code), None),
        Exit::Killed(signal) => (None, signal.map(Signal::number)),
    };
    Ended {
        code,
        signal,
        stopped: finished.stopped,
    }
}
