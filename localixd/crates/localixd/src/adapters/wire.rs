//! Where the core's frames meet each connection's ACP version (D3): every frame a connection
//! delivers and every frame the core sends one passes its wire (`crate::versions`) here, the one
//! place each way. What a wire answers at once goes straight back to the connection; what it makes
//! for the core waits in [`Wires`] for the shell to take before its next mail. What a translation
//! could not carry is logged by name, never by content (S7).
//!
//! No connection holds another (P2): a frame a connection has no room for waits on its own
//! account (`toward`), and one too far behind is cut (S6: `client.too_slow`, `harness.too_slow`).

use std::collections::{BTreeMap, VecDeque};

use localixd_acp1::{Ids, Loss};
use localixd_contracts::frame::{ToClient, ToHarness};
use localixd_core::{ConnId, HarnessConn, Input, Level, Log};

use super::Adapters;
use super::toward::TooFar;
use crate::shell::Arrived;
use crate::versions::{ClientWire, HarnessWire};

/// Each open connection's wire, and the inputs made for the core in order.
#[derive(Debug, Default)]
pub(super) struct Wires {
    clients: BTreeMap<ConnId, ClientWire>,
    harnesses: BTreeMap<HarnessConn, HarnessWire>,
    /// The last id a translator of a harness that is gone made.
    ids: Ids,
    made: VecDeque<Input>,
}

impl Wires {
    /// Registers a new client connection's wire.
    pub(super) fn open_client(&mut self, conn: ConnId) {
        self.clients.insert(conn, ClientWire::default());
    }

    /// Registers a new harness connection's wire.
    pub(super) fn open_harness(&mut self, conn: HarnessConn) {
        self.harnesses.insert(conn, HarnessWire::default());
    }

    /// Queues an input made directly on the shell task without sending through the mailbox (P2).
    pub(super) fn push(&mut self, input: Input) {
        self.made.push_back(input);
    }

    /// The next input made for the core.
    pub(super) fn made(&mut self) -> Option<Input> {
        self.made.pop_front()
    }

    /// A client connection closed: its wire is forgotten.
    pub(super) fn client_gone(&mut self, conn: ConnId) {
        self.clients.remove(&conn);
    }

    /// A harness process ended: its wire is forgotten, but for the last id its translator made.
    pub(super) fn harness_gone(&mut self, conn: HarnessConn) {
        let gone = self.harnesses.remove(&conn);
        self.ids = self.ids.max(gone.map_or_default(|wire| wire.ids()));
    }

    /// The harness said which version it speaks. Its sessions may have begun in a process before
    /// this one, so its translator, if it has one, makes no id a translator made before it.
    fn version_known(&mut self, conn: HarnessConn) {
        let last = (self.harnesses.values().map(HarnessWire::ids)).fold(self.ids, Ids::max);
        if let Some(HarnessWire::V1(codec)) = self.harnesses.get_mut(&conn) {
            codec.go_on_from(last);
        }
    }
}

impl Adapters {
    /// A frame a connection delivered, through its wire: the core's inputs kept, the answers its
    /// version gives at once sent back. Late frames for a connection already gone are ignored so
    /// wires never leak or lose v1 translation state (D3, S6).
    pub(super) fn take_frame(&mut self, frame: Arrived) {
        match frame {
            Arrived::Client(conn, frame) => {
                let Some(wire) = self.wires.clients.get_mut(&conn) else {
                    return;
                };
                if matches!(wire, ClientWire::V2)
                    && !matches!(&frame, localixd_contracts::frame::Inbound::Request { method, .. } if method == "initialize")
                {
                    self.wires.made.push_back(Input::from_client(conn, frame));
                    return;
                }
                let step = wire.arrived(frame);
                self.lost(&step.lost);
                let inputs = step.on.into_iter().map(|on| Input::from_client(conn, on));
                self.wires.made.extend(inputs);
                for back in step.back {
                    self.send_client(conn, back);
                }
            }
            Arrived::Harness(conn, frame) => {
                let Some(wire) = self.wires.harnesses.get_mut(&conn) else {
                    return;
                };
                if matches!(wire, HarnessWire::V2) {
                    self.wires.made.push_back(Input::from_harness(conn, frame));
                    return;
                }
                let known = matches!(wire, HarnessWire::V1(_));
                let step = wire.arrived(frame);
                if !known {
                    self.wires.version_known(conn);
                }
                self.lost(&step.lost);
                let inputs = step.on.into_iter().map(|on| Input::from_harness(conn, on));
                self.wires.made.extend(inputs);
                for back in step.back {
                    self.send_harness(conn, back);
                }
            }
        }
    }

    /// A frame of the core's for a client, through its wire.
    pub(super) fn carry_client(&mut self, conn: ConnId, frame: ToClient) {
        let Some(wire) = self.wires.clients.get_mut(&conn) else {
            return;
        };
        if matches!(wire, ClientWire::Opening | ClientWire::V2) {
            self.send_client(conn, frame);
            return;
        }
        let step = wire.sending(frame);
        self.lost(&step.lost);
        let inputs = step
            .back
            .into_iter()
            .map(|back| Input::from_client(conn, back));
        self.wires.made.extend(inputs);
        for on in step.on {
            self.send_client(conn, on);
        }
    }

    /// A frame of the core's for a harness, through its wire.
    pub(super) fn carry_harness(&mut self, conn: HarnessConn, frame: ToHarness) {
        let Some(wire) = self.wires.harnesses.get_mut(&conn) else {
            return;
        };
        if matches!(wire, HarnessWire::V2) {
            self.send_harness(conn, frame);
            return;
        }
        let step = wire.sending(frame);
        self.lost(&step.lost);
        let inputs = step
            .back
            .into_iter()
            .map(|back| Input::from_harness(conn, back));
        self.wires.made.extend(inputs);
        for on in step.on {
            self.send_harness(conn, on);
        }
    }

    /// Sends a client a frame, or lets the client go when it is too far behind to be sent more:
    /// it resumes from its cursor when it comes back.
    fn send_client(&mut self, conn: ConnId, frame: ToClient) {
        let sent = (self.clients.get_mut(&conn)).map(|toward| toward.send(frame));
        if sent == Some(Err(TooFar)) {
            self.drop_client(conn);
        }
    }

    /// Sends a harness a frame, or stops the harness when it is too far behind to be sent more.
    fn send_harness(&mut self, conn: HarnessConn, frame: ToHarness) {
        let sent = (self.harnesses.get_mut(&conn)).map(|harness| harness.toward.send(frame));
        if sent == Some(Err(TooFar)) {
            self.drop_harness(conn);
        }
    }

    /// Sends on what waited for room in a connection's outbox, each as far as it goes.
    pub(super) fn go_on(&mut self) {
        let clients: Vec<ConnId> = (self.clients.iter_mut())
            .filter_map(|(conn, toward)| toward.go_on().is_err().then_some(*conn))
            .collect();
        for conn in clients {
            self.drop_client(conn);
        }
        let harnesses: Vec<HarnessConn> = (self.harnesses.iter_mut())
            .filter_map(|(conn, harness)| harness.toward.go_on().is_err().then_some(*conn))
            .collect();
        for conn in harnesses {
            self.drop_harness(conn);
        }
    }

    fn drop_client(&mut self, conn: ConnId) {
        if let Some(toward) = self.clients.remove(&conn) {
            toward.cut();
            let slow = Log::new(Level::Warn, "client.too_slow").with("conn", format!("{conn:?}"));
            self.log.write(&slow);
        }
    }

    fn drop_harness(&mut self, conn: HarnessConn) {
        if let Some(mut harness) = self.harnesses.remove(&conn) {
            harness.toward.cut();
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
