//! Using the computer from a turn (LXD-043 B1-B5), the core in process on a test system port:
//! the component's word fed as inputs, what the core asks of it kept. No machine is touched.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "sessions/rig.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod rig;
#[path = "sessions/seen.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod seen;

#[path = "computer/kit.rs"]
#[allow(dead_code, reason = "each test file uses part of it")]
mod kit;

#[path = "computer/ends.rs"]
mod ends;
#[path = "computer/kept.rs"]
mod kept;
#[path = "computer/props.rs"]
mod props;
#[path = "computer/refused.rs"]
mod refused;
