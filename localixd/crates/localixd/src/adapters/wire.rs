//! Where the core's frames meet each connection's ACP version (D3): every frame a connection
//! delivers and every frame the core sends one passes its wire (`crate::versions`) here, the one
//! place each way. What a wire answers at once goes straight back to the connection; what it makes
//! for the core waits in [`Wires`] for the shell to take before its next mail. What a translation
//! could not carry is logged by name, never by content (S7).
//!
//! A client that does not keep up holds no one else (S6, P2): a frame waits for room in its
//! outbox at most [`SLOW_CLIENT`], and a client whose transport took nothing in that time is cut
//! (`client.too_slow`); one that still moves is slow, not stopped, and waits again. The waits of
//! one input share one deadline, so clients that stopped together cost the others one wait, not
//! one each. A cut client's turns go on (D6); it comes back from its cursor as after any close.

use std::collections::{BTreeMap, VecDeque};
use std::time::Duration;

use tokio::time::Instant;

use localixd_acp::Busy;
use localixd_acp1::Loss;
use localixd_contracts::frame::{ToClient, ToHarness};
use localixd_core::{ConnId, HarnessConn, Input, Level, Log};

use super::Adapters;
use crate::shell::Arrived;
use crate::versions::{ClientWire, HarnessWire};

/// How long the shell waits for room in a client's full outbox before it cuts that client: the
/// most one client that stopped reading may hold the others, once.
pub const SLOW_CLIENT: Duration = Duration::from_millis(250);
/// How long the shell waits for room in a harness's full outbox before cutting and stopping it
/// so a wedged harness cannot freeze the daemon (S6, P2).
const SLOW_HARNESS: Duration = Duration::from_secs(2);

/// Each open connection's wire, and the inputs made for the core in order.
#[derive(Debug, Default)]
pub(super) struct Wires {
    clients: BTreeMap<ConnId, ClientWire>,
    harnesses: BTreeMap<HarnessConn, HarnessWire>,
    made: VecDeque<Input>,
    /// When the waits for full outboxes of the input being carried out end: set by the first,
    /// shared by the rest, cleared once the input's effects are out ([`Wires::settled`]).
    full_until: Option<Instant>,
}

impl Wires {
    /// Queues an input made directly on the shell task without sending through the mailbox (P2).
    pub(super) fn push(&mut self, input: Input) {
        self.made.push_back(input);
    }

    /// The next input made for the core.
    pub(super) fn made(&mut self) -> Option<Input> {
        self.made.pop_front()
    }

    /// Every effect of one input is out: the next input's waits get a deadline of their own.
    pub(super) fn settled(&mut self) {
        self.full_until = None;
    }

    /// A client connection closed: its wire is forgotten.
    pub(super) fn client_gone(&mut self, conn: ConnId) {
        self.clients.remove(&conn);
    }

    /// A harness process ended: its wire is forgotten.
    pub(super) fn harness_gone(&mut self, conn: HarnessConn) {
        self.harnesses.remove(&conn);
    }
}

impl Adapters {
    /// A frame a connection delivered, through its wire: the core's inputs kept, the answers its
    /// version gives at once sent back.
    pub(super) async fn take_frame(&mut self, frame: Arrived) {
        match frame {
            Arrived::Client(conn, frame) => {
                let step = self.wires.clients.entry(conn).or_default().arrived(frame);
                self.lost(&step.lost);
                let inputs = step.on.into_iter().map(|on| Input::from_client(conn, on));
                self.wires.made.extend(inputs);
                for back in step.back {
                    self.send_client(conn, back).await;
                }
            }
            Arrived::Harness(conn, frame) => {
                let step = self.wires.harnesses.entry(conn).or_default().arrived(frame);
                self.lost(&step.lost);
                let inputs = step.on.into_iter().map(|on| Input::from_harness(conn, on));
                self.wires.made.extend(inputs);
                for back in step.back {
                    self.send_harness(conn, back).await;
                }
            }
        }
    }

    /// A frame of the core's for a client, through its wire.
    pub(super) async fn carry_client(&mut self, conn: ConnId, frame: ToClient) {
        let step = self.wires.clients.entry(conn).or_default().sending(frame);
        self.lost(&step.lost);
        let inputs = step
            .back
            .into_iter()
            .map(|back| Input::from_client(conn, back));
        self.wires.made.extend(inputs);
        for on in step.on {
            self.send_client(conn, on).await;
        }
    }

    /// A frame of the core's for a harness, through its wire.
    pub(super) async fn carry_harness(&mut self, conn: HarnessConn, frame: ToHarness) {
        let step = self.wires.harnesses.entry(conn).or_default().sending(frame);
        self.lost(&step.lost);
        let inputs = step
            .back
            .into_iter()
            .map(|back| Input::from_harness(conn, back));
        self.wires.made.extend(inputs);
        for on in step.on {
            self.send_harness(conn, on).await;
        }
    }

    /// Sends a client a frame; a connection gone drops it, its close comes back as mail. A full
    /// outbox is waited for until the input's shared deadline (a moving transport earns a
    /// [`SLOW_CLIENT`] of its own each time); a client that took nothing by then is cut and the
    /// frame dropped with everything it was still owed: its close comes back as mail too.
    async fn send_client(&mut self, conn: ConnId, mut frame: ToClient) {
        let Some(outbox) = self.clients.get(&conn) else {
            return;
        };
        let mut until = None;
        loop {
            frame = match outbox.try_send(frame) {
                Ok(()) | Err(Busy::Gone) => return,
                Err(Busy::Full(frame)) => frame,
            };
            let deadline = *until.get_or_insert_with(|| {
                *self
                    .wires
                    .full_until
                    .get_or_insert_with(|| Instant::now() + SLOW_CLIENT)
            });
            let written = outbox.written();
            match tokio::time::timeout_at(deadline, outbox.room()).await {
                Ok(Ok(())) => {}
                Ok(Err(_gone)) => return,
                Err(_late) if outbox.written() > written => {
                    until = Some(Instant::now() + SLOW_CLIENT);
                }
                Err(_late) => break,
            }
        }
        if let Some(outbox) = self.clients.remove(&conn) {
            outbox.cut();
            let slow = Log::new(Level::Warn, "client.too_slow").with("conn", format!("{conn:?}"));
            self.log.write(&slow);
        }
    }

    /// Sends a harness a frame; a process gone drops it, its end comes back as mail. A wedged
    /// harness whose outbox stays full with no progress past [`SLOW_HARNESS`] is cut and stopped
    /// so it cannot freeze the daemon (S6, P2).
    async fn send_harness(&mut self, conn: HarnessConn, mut frame: ToHarness) {
        let Some(harness) = self.harnesses.get(&conn) else {
            return;
        };
        let mut until = None;
        loop {
            frame = match harness.outbox.try_send(frame) {
                Ok(()) | Err(Busy::Gone) => return,
                Err(Busy::Full(frame)) => frame,
            };
            let deadline = *until.get_or_insert_with(|| Instant::now() + SLOW_HARNESS);
            let written = harness.outbox.written();
            match tokio::time::timeout_at(deadline, harness.outbox.room()).await {
                Ok(Ok(())) => {}
                Ok(Err(_gone)) => return,
                Err(_late) if harness.outbox.written() > written => {
                    until = Some(Instant::now() + SLOW_HARNESS);
                }
                Err(_late) => break,
            }
        }
        if let Some(mut harness) = self.harnesses.remove(&conn) {
            harness.outbox.cut();
            if let Some(stop) = harness.stop.take() {
                let _ended = stop.send(());
            }
            let slow = Log::new(Level::Warn, "harness.too_slow").with("conn", format!("{conn:?}"));
            self.log.write(&slow);
        }
    }

    /// What a translation could not carry, at debug: a v1 peer gets less, by design.
    fn lost(&self, lost: &[Loss]) {
        for loss in lost {
            self.log
                .write(&Log::new(Level::Debug, "acp1.lost").with("what", loss));
        }
    }
}
