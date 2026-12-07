//! A harness process as the shell starts it, and what the shell says of one that could not start
//! or has ended: the core hears each as the same `HarnessEvent`s, whatever the process's way out.

use localixd_acp::Lines;
use localixd_core::{Ended, HarnessConn, HarnessEvent, Input, Level, Log, Spawn};
use localixd_process::{Exit, Finished, Launch, Launched, Program, Signal};
use localixd_transport::HARNESS_MESSAGE_BYTES;
use tokio::sync::oneshot;

use super::{Adapters, Harness, ToCore};
use crate::shell::Mail;

impl Adapters {
    /// Starts a harness process in its own group and drives its pipes as ACP lines; its end
    /// comes back as mail (S3).
    pub(super) async fn spawn(&mut self, spawn: Spawn) {
        let conn = spawn.conn;
        let Some((program, args)) = spawn.argv.split_first() else {
            return self.not_started(conn, "an empty argv").await;
        };
        let started = Program::new(program).args(args).env(&spawn.env);
        let Launched {
            stdin,
            stdout,
            life,
        } = match localixd_process::launch(&Launch::new(started)).await {
            Ok(launched) => launched,
            Err(error) => return self.not_started(conn, &error.to_string()).await,
        };
        let mut line =
            Log::new(Level::Info, "harness.started").with("harness", spawn.harness.as_str());
        if life.busy() > 0 {
            // Its program was busy for a moment (written just before, ETXTBSY) and was tried
            // again: said once, on the line that says it started.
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
        self.tasks.spawn(async move {
            if let Err(error) =
                localixd_acp::drive_harness(Lines::new(sink, stream), deliver, driven, inbox).await
            {
                log.write(&Log::new(Level::Warn, "harness.connection_failed").with("error", error));
            }
        });
        let (stop, stopped) = oneshot::channel::<()>();
        let (mailbox, waited) = (self.mailbox.clone(), self.log);
        let (kept, group) = (self.groups.clone(), life.id());
        self.tasks.spawn(async move {
            // A dropped sender stops it too: the daemon is ending and nothing it started outlives it.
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
            drop(
                mailbox
                    .send(Mail::Input(Input::Harness(
                        conn,
                        HarnessEvent::Ended(ended),
                    )))
                    .await,
            );
        });
        self.harnesses.insert(
            conn,
            Harness {
                outbox,
                stop: Some(stop),
            },
        );
    }

    /// A harness that could not be started: the core hears it closed and ended, as for one that
    /// ended at once.
    pub(super) async fn not_started(&mut self, conn: HarnessConn, why: &str) {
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
            drop(
                self.mailbox
                    .send(Mail::Input(Input::Harness(conn, event)))
                    .await,
            );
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
