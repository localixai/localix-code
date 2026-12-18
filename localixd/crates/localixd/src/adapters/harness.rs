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
    /// comes back as mail (S3).
    pub(super) async fn spawn(&mut self, spawn: Spawn) {
        let conn = spawn.conn;
        let Some((program, args)) = spawn.argv.split_first() else {
            return self.not_started(conn, "an empty argv");
        };
        let started = Program::new(program).args(args).env(&spawn.env);
        let Launched {
            stdin,
            stdout,
            life,
        } = match localixd_process::launch(&Launch::new(started)).await {
            Ok(launched) => launched,
            Err(error) => return self.not_started(conn, &error.to_string()),
        };
        let mut line =
            Log::new(Level::Info, "harness.started").with("harness", spawn.harness.as_str());
        if life.busy() > 0 {
            line = line.with("busy_tries", life.busy());
        }
        self.log.write(&line);
        self.groups.started(life.id()).await;
        let (sink, stream) = localixd_transport::over(stdout, stdin, HARNESS_MESSAGE_BYTES);
        let (outbox, inbox) = localixd_acp::outbox();
        let deliver = ToCore {
            conn,
            mailbox: self.mailbox.clone(),
        };
        let (driven, log) = (outbox.clone(), self.log);
        let pump = tokio::spawn(async move {
            if let Err(error) =
                localixd_acp::drive_harness((sink, stream), deliver, driven, inbox).await
            {
                log.write(&Log::new(Level::Warn, "harness.connection_failed").with("error", error));
            }
        });
        let (stop, stopped) = oneshot::channel::<()>();
        let (mailbox, waited) = (self.mailbox.clone(), self.log);
        let (kept, group) = (self.groups.clone(), life.id());
        let cut = outbox.clone();
        self.tasks.spawn(async move {
            let finished = life.run(async { drop(stopped.await) }).await;
            kept.ended(group).await;
            let ended = match finished {
                Ok(finished) => ended_of(&finished),
                Err(error) => {
                    waited
                        .write(&Log::new(Level::Warn, "harness.wait_failed").with("error", error));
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
                cut.cut();
            }
            drop(
                mailbox
                    .send(Mail::Input(Input::Harness(
                        conn,
                        HarnessEvent::Ended(ended),
                    )))
                    .await,
            );
        });
        self.wires.open_harness(conn);
        self.harnesses.insert(
            conn,
            Harness {
                outbox,
                stop: Some(stop),
            },
        );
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
