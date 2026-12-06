//! One open terminal as the core keeps it: what it runs and where, its size, the need a device
//! other than its opener must meet to reach it (S1), the connections attached, its kept output
//! (`ring.rs`) and where its program stands. What it wrote reaches every attached connection that
//! hears the extension, in order, each chunk with the `seq` of its first byte; a connection
//! attaching reads the kept bytes from its cursor first. A connection going away only detaches
//! (as a client leaving a session never cancels its turn, D6).

use std::collections::BTreeSet;

use localixd_contracts::access::Decision;
use localixd_contracts::ext::terminals::{
    Cells, TerminalEnd, TerminalEntry, TerminalExited, TerminalOutput, TerminalSource,
};
use localixd_contracts::ids::{DeviceId, TerminalId};
use localixd_contracts::wire::{Base64, Count, SafeInt};

use super::ring::{Ring, Since};
use crate::access::{Need, decision_for};
use crate::input::Ended;
use crate::{ConnId, World};

/// `_ai.localix/terminals/output`.
const OUTPUT: &str = "_ai.localix/terminals/output";
/// `_ai.localix/terminals/exited`.
const EXITED: &str = "_ai.localix/terminals/exited";
/// The most bytes one output notification carries.
pub(super) const OUTPUT_CHUNK: usize = 64 * 1024;

/// Where a terminal's program stands.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Life {
    /// It runs.
    Running,
    /// It ended; the terminal stays until it is closed, so its last output can be read.
    Ended(Ended),
    /// It was closed while it ran: its end is awaited, then the terminal is forgotten.
    Closing,
}

/// One open terminal.
#[derive(Debug, Clone)]
pub(super) struct Terminal {
    pub(super) id: TerminalId,
    pub(super) source: TerminalSource,
    pub(super) cwd: String,
    pub(super) cols: Cells,
    pub(super) rows: Cells,
    /// What a device other than the opener needs to reach it.
    pub(super) need: Need,
    pub(super) opener: DeviceId,
    pub(super) attached: BTreeSet<ConnId>,
    pub(super) ring: Ring,
    pub(super) life: Life,
}

impl Terminal {
    /// Whether the device of `conn` may reach it: the device that opened it, or one whose grant
    /// allows what opening it needed, now (a grant is read anew each time, S1).
    pub(super) fn reachable(&self, world: &World, conn: ConnId) -> bool {
        world.peers().get(conn).is_some_and(|peer| {
            let grant = peer.grant();
            grant.device == self.opener || decision_for(grant, &self.need, false) == Decision::Allow
        })
    }

    /// How its program ended, as the wire says it; none while it runs.
    fn end(&self) -> Option<TerminalEnd> {
        match &self.life {
            Life::Ended(ended) => Some(TerminalEnd {
                code: ended.code.map(SafeInt::from),
                signal: ended.signal.map(SafeInt::from),
            }),
            Life::Running | Life::Closing => None,
        }
    }

    /// It as `_ai.localix/terminals/list` gives it.
    pub(super) fn entry(&self) -> Option<TerminalEntry> {
        Some(TerminalEntry {
            terminal_id: self.id.clone(),
            source: self.source.clone().into(),
            cwd: self.cwd.clone(),
            cols: self.cols,
            rows: self.rows,
            cursor: Count::new(self.ring.end()).ok()?,
            exited: self.end(),
        })
    }

    /// The connections attached whose device may still reach it: a grant narrowed since they
    /// attached stops what they hear at once.
    fn hearers(&self, world: &World) -> Vec<ConnId> {
        (self.attached.iter().copied())
            .filter(|conn| self.reachable(world, *conn))
            .collect()
    }

    /// Keeps what it wrote and sends it to every connection attached.
    pub(super) fn wrote(&mut self, world: &mut World, bytes: &[u8]) {
        let seq = self.ring.push(bytes);
        let hearers = self.hearers(world);
        if hearers.is_empty() {
            return;
        }
        for (at, chunk) in chunks(seq, bytes, &[]) {
            if let Some(params) = output(world, &self.id, at, &chunk) {
                for conn in &hearers {
                    world.notify(*conn, OUTPUT, params.clone());
                }
            }
        }
    }

    /// Sends `conn` the kept bytes `since` names, then its program's end when it has ended.
    pub(super) fn replay(&self, world: &mut World, conn: ConnId, since: Since<'_>) {
        for (at, chunk) in chunks(since.from, since.head, since.tail) {
            if let Some(params) = output(world, &self.id, at, &chunk) {
                world.notify(conn, OUTPUT, params);
            }
        }
        if let Some(params) = self.exited(world) {
            world.notify(conn, EXITED, params);
        }
    }

    /// Its program ended: every connection attached is told.
    pub(super) fn ended(&mut self, world: &mut World, ended: Ended) {
        self.life = Life::Ended(ended);
        if let Some(params) = self.exited(world) {
            for conn in &self.hearers(world) {
                world.notify(*conn, EXITED, params.clone());
            }
        }
    }

    /// `_ai.localix/terminals/exited`'s params, once its program ended.
    fn exited(&self, world: &mut World) -> Option<serde_json::Value> {
        let end = self.end()?;
        let exited = TerminalExited {
            terminal_id: self.id.clone(),
            code: end.code,
            signal: end.signal,
        };
        world.serialized(&exited).ok()
    }
}

/// `_ai.localix/terminals/output`'s params for `bytes` starting at `seq`.
fn output(world: &mut World, id: &TerminalId, seq: u64, bytes: &[u8]) -> Option<serde_json::Value> {
    let output = TerminalOutput {
        terminal_id: id.clone(),
        seq: Count::new(seq).ok()?,
        data: Base64::new(bytes.to_vec()),
    };
    world.serialized(&output).ok()
}

/// The bytes of `head` then `tail`, in chunks of at most [`OUTPUT_CHUNK`], each with the `seq` of
/// its first byte, counted from `seq`.
fn chunks(seq: u64, head: &[u8], tail: &[u8]) -> Vec<(u64, Vec<u8>)> {
    let mut out = Vec::new();
    let mut at = seq;
    let mut chunk = Vec::with_capacity(head.len().saturating_add(tail.len()).min(OUTPUT_CHUNK));
    for byte in head.iter().chain(tail) {
        chunk.push(*byte);
        if chunk.len() == OUTPUT_CHUNK {
            let full = std::mem::take(&mut chunk);
            let next = at.saturating_add(u64::try_from(full.len()).unwrap_or(u64::MAX));
            out.push((at, full));
            at = next;
        }
    }
    if !chunk.is_empty() {
        out.push((at, chunk));
    }
    out
}
