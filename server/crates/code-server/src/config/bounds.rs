//! Operational limits and timing defaults for the unified `code-server`.

use serde::Deserialize;

const MIB: u64 = 1024 * 1024;

/// Operational limits for the relay side.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub(crate) struct Limits {
    pub(crate) streams_per_device: u32,
    pub(crate) machines_per_account: u32,
    pub(crate) bytes_per_second: u64,
    pub(crate) burst_bytes: u64,
    pub(crate) max_frame_bytes: usize,
    pub(crate) connections: usize,
    pub(crate) enroll_requests: usize,
    pub(crate) enroll_requests_per_device: usize,
    pub(crate) enroll_refusals: usize,
    pub(crate) computers_held: usize,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            streams_per_device: 32,
            machines_per_account: 16,
            bytes_per_second: 8 * MIB,
            burst_bytes: 32 * MIB,
            // One record of a stream's channels (localixd docs/channels.md, "Records").
            max_frame_bytes: 64 * 1024,
            connections: 10_000,
            enroll_requests: 10,
            enroll_requests_per_device: 5,
            enroll_refusals: 3,
            computers_held: 8,
        }
    }
}

/// Relay timing settings, in seconds.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub(crate) struct RelayTiming {
    pub(crate) proof: u64,
    pub(crate) hello: u64,
    pub(crate) ping: u64,
    pub(crate) silence: u64,
    pub(crate) pairing: u64,
    pub(crate) drain: u64,
    pub(crate) restart_spread: u64,
    pub(crate) keys_refetch: u64,
    pub(crate) enroll_request: u64,
    pub(crate) enroll_window: u64,
    pub(crate) enroll_block: u64,
    pub(crate) enroll_reveal: u64,
    pub(crate) enroll_outcome: u64,
    pub(crate) computers_wait: u64,
}

impl Default for RelayTiming {
    fn default() -> Self {
        Self {
            proof: 10,
            hello: 10,
            ping: 15,
            silence: 60,
            pairing: 10,
            drain: 30,
            restart_spread: 10,
            keys_refetch: 30,
            enroll_request: 300,
            enroll_window: 600,
            enroll_block: 3600,
            enroll_reveal: 60,
            enroll_outcome: 600,
            computers_wait: 25,
        }
    }
}

/// Session timing settings, in seconds.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub(crate) struct SessionTiming {
    pub(crate) flow: u64,
    pub(crate) idle: u64,
    pub(crate) max: u64,
    pub(crate) profile: u64,
    pub(crate) keys_refetch: u64,
    pub(crate) upstream: u64,
}

impl Default for SessionTiming {
    fn default() -> Self {
        Self {
            flow: 600,
            idle: 2_592_000,
            max: 7_776_000,
            profile: 86_400,
            keys_refetch: 30,
            upstream: 10,
        }
    }
}
