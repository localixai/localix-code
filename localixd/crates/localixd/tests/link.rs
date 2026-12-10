//! The link's conformance (AGENTS.md V3): each case runs `localixd serve` signed in at a fake
//! issuer (`localixd_conformance::issuer`) and linked to a fake relay
//! (`localixd_conformance::relay`), with a browser that pairs and opens as the web does, or
//! other machines that join the account's trust log, and asserts the outcome (close codes and
//! reasons, the device `initialize` names, the status file, the dials, what `localixd machines`
//! and `localixd devices` say, the log the relay holds, what a lying relay is caught at). Where the
//! opened ACP is deterministic it is also compared with its recorded trace (`link/traces/`: the
//! contract; `LOCALIXD_CONFORMANCE_RECORD=1` rewrites it, for an intended change of it only).

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure (clippy.toml allows this in #[test] fns only)"
)]
#[path = "link/alive.rs"]
mod alive;
#[path = "link/browser.rs"]
mod browser;
#[path = "link/lies.rs"]
mod lies;
#[path = "link/lifecycle.rs"]
mod lifecycle;
#[path = "link/machines.rs"]
mod machines;
#[path = "link/members.rs"]
mod members;
#[path = "link/pairing.rs"]
mod pairing;
#[path = "link/rig.rs"]
mod rig;
#[path = "link/tamper.rs"]
mod tamper;
#[path = "link/trust.rs"]
mod trust;

use localixd_conformance::{Failure, Outcome};
use rig::Rig;
use std::path::Path;

/// The cases whose opened ACP is compared with its recording: the rest assert
/// outcomes only (a random canary, session ids, refusals with no ACP at all).
const TRACED: &[&str] = &["link_pair_then_open", "link_reopen_with_ik"];

/// What of a traced case is an id: the browser's device, named from its random key.
const IDS: &[&str] = &["/result/_meta/ai.localix~1daemon/access/device"];

fn here() -> &'static Path {
    Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/link"))
}

fn run(case: &str, body: fn(&mut Rig) -> Outcome) -> Outcome {
    let mut rig = Rig::new(Path::new(env!("CARGO_BIN_EXE_localixd")))?;
    body(&mut rig).map_err(|Failure(why)| rig.failed(&why))?;
    if !TRACED.contains(&case) {
        return Ok(());
    }
    let lines = rig.trace.lines(&[], IDS);
    localixd_conformance::golden::check(here(), case, &lines)
}

fn check(case: &str, body: fn(&mut Rig) -> Outcome) {
    if let Err(Failure(why)) = run(case, body) {
        panic!("{case}: {why}");
    }
}

/// One test for each case.
macro_rules! cases {
    ($($module:ident :: $case:ident),* $(,)?) => {$(
        #[test]
        fn $case() {
            check(stringify!($case), $module::$case);
        }
    )*};
}

cases!(
    pairing::link_pair_then_open,
    pairing::link_reopen_with_ik,
    pairing::link_wrong_psk,
    pairing::link_revoked_device,
    pairing::link_access_log,
    tamper::link_swapped_static_key,
    tamper::link_bit_flip,
    tamper::link_replayed_first,
    tamper::link_other_machine_refuses_the_pin,
    tamper::link_canary_sealed,
    alive::link_silent_relay_redials,
    alive::link_half_closed_redials,
    lifecycle::link_relay_restart_redials,
    lifecycle::link_replaced_by_a_newer_link,
    lifecycle::link_sign_out_closes,
    machines::link_machines_other_account_isolated,
    trust::link_trust_genesis,
    trust::link_trust_approve_by_cli_and_reach,
    trust::link_trust_approve_by_acp,
    trust::link_trust_wrong_code,
    trust::link_trust_deny,
    trust::link_trust_enroll_key_once,
    trust::link_trust_remove_cuts_a_session,
    trust::link_trust_unread_is_said,
    lies::link_trust_rollback_is_refused,
    lies::link_trust_split_is_found,
);
