//! The relay's metrics in Prometheus' text format, served on their own loopback address: the
//! connections by endpoint and how many are open, refusals by reason, bytes carried, streams
//! paired and open, links replaced, machines on the link. Counters are atomics; refusals are a
//! small map by a fixed set of reasons.

use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, PoisonError};

/// An endpoint of WebSockets, counted apart.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Endpoint {
    Link,
    Spare,
    Stream,
    Connect,
    Enroll,
    Pair,
    Reach,
}

impl Endpoint {
    /// Every endpoint, in the order of the enum and of the text.
    const ALL: [Self; 7] = [
        Self::Link,
        Self::Spare,
        Self::Stream,
        Self::Connect,
        Self::Enroll,
        Self::Pair,
        Self::Reach,
    ];

    /// Its name in the metrics and the log.
    pub(crate) const fn label(self) -> &'static str {
        match self {
            Self::Link => "link",
            Self::Spare => "spare",
            Self::Stream => "stream",
            Self::Connect => "connect",
            Self::Enroll => "enroll",
            Self::Pair => "pair",
            Self::Reach => "reach",
        }
    }
}

/// The relay's counters.
#[derive(Default)]
pub(crate) struct Metrics {
    connections: [AtomicU64; Endpoint::ALL.len()],
    open: AtomicU64,
    refusals: Mutex<BTreeMap<&'static str, u64>>,
    bytes: AtomicU64,
    streams: AtomicU64,
    streams_open: AtomicU64,
    replacements: AtomicU64,
}

impl Metrics {
    /// A WebSocket of `endpoint` was upgraded.
    pub(crate) fn connected(&self, endpoint: Endpoint) {
        if let Some(count) = self.connections.get(endpoint as usize) {
            count.fetch_add(1, Ordering::Relaxed);
        }
        self.open.fetch_add(1, Ordering::Relaxed);
    }

    /// A WebSocket ended.
    pub(crate) fn disconnected(&self) {
        self.open.fetch_sub(1, Ordering::Relaxed);
    }

    /// A connection or a request was refused for `reason`.
    pub(crate) fn refused(&self, reason: &'static str) {
        let mut refusals = self.refusals.lock().unwrap_or_else(PoisonError::into_inner);
        *refusals.entry(reason).or_default() += 1;
    }

    /// `bytes` were carried on a stream.
    pub(crate) fn carried(&self, bytes: usize) {
        self.bytes
            .fetch_add(u64::try_from(bytes).unwrap_or(u64::MAX), Ordering::Relaxed);
    }

    /// A stream was paired, or ended.
    pub(crate) fn stream(&self, opened: bool) {
        if opened {
            self.streams.fetch_add(1, Ordering::Relaxed);
            self.streams_open.fetch_add(1, Ordering::Relaxed);
        } else {
            self.streams_open.fetch_sub(1, Ordering::Relaxed);
        }
    }

    /// A link was replaced by a newer one of its device.
    pub(crate) fn replaced(&self) {
        self.replacements.fetch_add(1, Ordering::Relaxed);
    }

    /// The text format, with `machines` on the link now and `held` requests for the computers.
    pub(crate) fn render(&self, machines: usize, held: usize) -> String {
        let mut out = String::new();
        let load = |a: &AtomicU64| a.load(Ordering::Relaxed);
        let mut line = |name: &str, kind: &str, help: &str, values: &[(String, u64)]| {
            let _w = writeln!(out, "# HELP {name} {help}\n# TYPE {name} {kind}");
            for (labels, value) in values {
                let _w = writeln!(out, "{name}{labels} {value}");
            }
        };
        let by_endpoint: Vec<_> = Endpoint::ALL
            .iter()
            .zip(&self.connections)
            .map(|(e, c)| (format!("{{endpoint=\"{}\"}}", e.label()), load(c)))
            .collect();
        line(
            "relay_connections_total",
            "counter",
            "WebSockets upgraded, by endpoint.",
            &by_endpoint,
        );
        line(
            "relay_connections_open",
            "gauge",
            "WebSockets open.",
            &[(String::new(), load(&self.open))],
        );
        let refusals: Vec<_> = self
            .refusals
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .iter()
            .map(|(r, n)| (format!("{{reason=\"{r}\"}}"), *n))
            .collect();
        line(
            "relay_refusals_total",
            "counter",
            "Connections and requests refused, by reason.",
            &refusals,
        );
        line(
            "relay_bytes_total",
            "counter",
            "Bytes carried on streams.",
            &[(String::new(), load(&self.bytes))],
        );
        line(
            "relay_streams_total",
            "counter",
            "Streams paired.",
            &[(String::new(), load(&self.streams))],
        );
        line(
            "relay_streams_open",
            "gauge",
            "Streams open.",
            &[(String::new(), load(&self.streams_open))],
        );
        line(
            "relay_replacements_total",
            "counter",
            "Links replaced by a newer link of their device.",
            &[(String::new(), load(&self.replacements))],
        );
        let machines = u64::try_from(machines).unwrap_or(u64::MAX);
        line(
            "relay_machines",
            "gauge",
            "Machines on the link.",
            &[(String::new(), machines)],
        );
        line(
            "relay_computers_held",
            "gauge",
            "Requests for the account's computers held until they change.",
            &[(String::new(), u64::try_from(held).unwrap_or(u64::MAX))],
        );
        out
    }
}

#[cfg(test)]
#[path = "metrics_tests.rs"]
mod tests;
