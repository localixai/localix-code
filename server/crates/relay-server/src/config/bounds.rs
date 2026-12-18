//! The relay's operational limits and timing defaults (docs/RELAY.md, "Limits", "Configuration").

use serde::Deserialize;

const MIB: u64 = 1024 * 1024;

/// The limits (docs/RELAY.md, "Limits").
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub(crate) struct Limits {
    pub(crate) streams_per_device: u32,
    pub(crate) machines_per_account: u32,
    pub(crate) bytes_per_second: u64,
    pub(crate) burst_bytes: u64,
    pub(crate) max_frame_bytes: usize,
    pub(crate) connections: usize,
    /// Enrollment requests an account may make in `timing.enroll_window`.
    pub(crate) enroll_requests: usize,
    /// Enrollment requests one device may make in `timing.enroll_window`.
    pub(crate) enroll_requests_per_device: usize,
    /// Refusals in `timing.enroll_window` that block an account's requests.
    pub(crate) enroll_refusals: usize,
    /// Requests for its computers an account may have held at once.
    pub(crate) computers_held: usize,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            streams_per_device: 32,
            machines_per_account: 16,
            bytes_per_second: 8 * MIB,
            burst_bytes: 32 * MIB,
            max_frame_bytes: 32 * 1024 * 1024,
            connections: 10_000,
            enroll_requests: 10,
            enroll_requests_per_device: 5,
            enroll_refusals: 3,
            computers_held: 8,
        }
    }
}

/// The times, in seconds.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub(crate) struct Timing {
    pub(crate) proof: u64,
    pub(crate) hello: u64,
    pub(crate) ping: u64,
    pub(crate) silence: u64,
    pub(crate) pairing: u64,
    pub(crate) drain: u64,
    pub(crate) restart_spread: u64,
    pub(crate) keys_refetch: u64,
    /// How long an enrollment request lives.
    pub(crate) enroll_request: u64,
    /// The window enrollment requests and refusals are counted in.
    pub(crate) enroll_window: u64,
    /// How long refusals block an account's requests.
    pub(crate) enroll_block: u64,
    /// How long a page has to reveal its key after a device accepted its request.
    pub(crate) enroll_reveal: u64,
    /// How long an ended enrollment's outcome is kept for a device that comes back.
    pub(crate) enroll_outcome: u64,
    /// The longest a request for the account's computers is held until they change.
    pub(crate) computers_wait: u64,
}

impl Default for Timing {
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
