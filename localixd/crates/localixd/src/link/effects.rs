//! What the link machine says, carried out: a dial of the link is a task ([`super::control`]) the
//! keeper aborts to give it up or drop the link; a stream is a task ([`super::stream`]) the keeper
//! gives orders to; a report goes to the log and, for the link's own state, to `link.status.json`
//! (the status file first: `link --status` must say what the link is even when the log cannot be
//! written).

use std::sync::Arc;

use localixd_core::{Level, Log};
use localixd_link::{Effect, Report, Target};
use tokio::sync::mpsc;

use super::keeper::Keeper;
use super::stream::Order;
use super::{control, files, stream};

/// How many frames the daemon says may wait for one dial's socket (S6).
const SAID_QUEUE: usize = 16;

impl Keeper {
    /// Carries out the machine's effects, in the order it gave them, then publishes what the
    /// link is doing.
    pub(super) async fn carry(&mut self, effects: Vec<Effect>) {
        self.carry_each(effects).await;
        self.publish_state();
    }

    async fn carry_each(&mut self, effects: Vec<Effect>) {
        for effect in effects {
            match effect {
                Effect::Report(report) => {
                    let up = matches!(report, Report::Up);
                    self.report(report).await;
                    if up {
                        self.announce_held();
                    }
                }
                Effect::RenewToken => self.renew(),
                Effect::DialControl { dial, url } => self.dial_control(dial, url),
                Effect::DropControl(dial) => {
                    if let Some(control) = self
                        .current
                        .as_mut()
                        .and_then(|current| current.controls.remove(&dial))
                    {
                        control.abort();
                    }
                    if let Some(current) = self.current.as_mut() {
                        current.says.remove(&dial);
                    }
                }
                Effect::DialStream { key, url, target } => {
                    let Some(current) = self.current.as_mut() else {
                        continue;
                    };
                    let dialing = stream::Dialing {
                        generation: current.generation,
                        key,
                        url,
                        spare: matches!(target, Target::Spare),
                        token: Arc::clone(&current.token),
                        admission: current.admission.clone(),
                        identity: Arc::clone(&current.identity),
                        keeper: self.own.clone(),
                        mailbox: self.mailbox.clone(),
                        log: self.log,
                        trust: self.trust.clone(),
                    };
                    current.streams.insert(key, self.wire.stream(dialing));
                }
                Effect::CloseStream(key) => {
                    let orders = self
                        .current
                        .as_mut()
                        .and_then(|current| current.streams.remove(&key));
                    if let Some(orders) = orders {
                        let _ended = orders.send(Order::Close).await;
                    }
                }
                Effect::Adopt { key, .. } => {
                    let Some(current) = self.current.as_mut() else {
                        continue;
                    };
                    if let Some(orders) = current.streams.get(&key) {
                        let _ended = orders.send(Order::Adopt).await;
                    }
                }
            }
        }
    }

    /// Dials the link's own socket for `dial` at `url`, with the token and the hello of now.
    fn dial_control(&mut self, dial: localixd_link::DialId, url: String) {
        let Some(current) = self.current.as_mut() else {
            return;
        };
        let (says, outgoing) = mpsc::channel(SAID_QUEUE);
        let dialing = control::Dialing {
            generation: current.generation,
            dial,
            url,
            token: Arc::clone(&current.token),
            admission: current.admission.clone(),
            noise: *current.identity.public().as_bytes(),
            admits: self.admits,
            keeper: self.own.clone(),
            outgoing,
            trust: self.trust.clone(),
        };
        current.controls.insert(dial, self.wire.control(dialing));
        current.says.insert(dial, says);
    }

    /// A report of the machine: the status file for the link's own state (a refused stream
    /// changes nothing there), then the log; never a token or a frame.
    async fn report(&mut self, report: Report) {
        let log = match &report {
            Report::Up => Log::new(Level::Info, "link.state").with("state", "up"),
            Report::Down { reason, retry_in } => Log::new(Level::Info, "link.state")
                .with("state", "down")
                .with("reason", reason)
                .with("retryInMs", retry_in.as_millis()),
            Report::Replaced => Log::new(Level::Warn, "link.state").with("state", "replaced"),
            Report::TokenRefused { reason } => Log::new(Level::Warn, "link.state")
                .with("state", "refused")
                .with("reason", reason)
                .with("waits", "a fresh token"),
            Report::Throttled { retry_after } => Log::new(Level::Info, "link.state")
                .with("state", "throttled")
                .with("retryAfterMs", retry_after.as_millis()),
            Report::Refused { id, reason } => Log::new(Level::Info, "link.state")
                .with("state", "refused")
                .with("id", id)
                .with("reason", reason),
        };
        if !matches!(report, Report::Refused { .. } | Report::Throttled { .. })
            && let Some(at) = files::wall()
        {
            self.status.report(&report, at);
            self.write_status().await;
        }
        self.log.write(&log);
    }
}
