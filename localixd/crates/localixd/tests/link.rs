//! The link's conformance (AGENTS.md V3): each case runs `localixd serve` signed in at a fake
//! issuer (`localixd_conformance::issuer`) and linked to Localix Code's relay, served in the
//! test's process behind a front that observes and misbehaves (`localixd_conformance::relay`), with a browser that pairs and opens as the web does, or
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
#[path = "link/anywhere.rs"]
mod anywhere;
#[path = "link/browser.rs"]
mod browser;
#[path = "link/by_account.rs"]
mod by_account;
#[path = "link/declined.rs"]
mod declined;
#[path = "link/granted.rs"]
mod granted;
#[path = "link/identity.rs"]
mod identity;
#[path = "link/kept.rs"]
mod kept;
#[path = "link/lies.rs"]
mod lies;
#[path = "link/lifecycle.rs"]
mod lifecycle;
#[path = "link/local.rs"]
mod local;
#[path = "link/machines.rs"]
mod machines;
#[path = "link/members.rs"]
mod members;
#[path = "link/own.rs"]
mod own;
#[path = "link/pairing.rs"]
mod pairing;
#[path = "link/ports.rs"]
mod ports;
#[path = "link/remote.rs"]
mod remote;
#[path = "link/remote_set.rs"]
mod remote_set;
#[path = "link/removed.rs"]
mod removed;
#[path = "link/rig.rs"]
mod rig;
#[path = "link/sign_in.rs"]
mod sign_in;
#[path = "link/tamper.rs"]
mod tamper;
#[path = "link/trust.rs"]
mod trust;
#[path = "link/web.rs"]
mod web;
#[path = "link/work.rs"]
mod work;

use localixd_conformance::{Failure, Outcome};
use rig::Rig;
use std::path::Path;

/// The cases whose opened ACP is compared with its recording: the rest assert
/// outcomes only (a random canary, session ids, refusals with no ACP at all).
const TRACED: &[&str] = &[
    "link_pair_then_open",
    "link_reopen_with_ik",
    "link_remote_set_on_the_machine_alone",
];

/// What of a traced case is an id: the browser's device, named from its random key.
const IDS: &[&str] = &["/result/_meta/ai.localix~1daemon/access/device"];

/// What is the run's own and so noise: the machine's device id, of a key made for this run, and
/// the issuer the rig started on a port of its own.
const NOISE: &[&str] = &[
    "/result/_meta/ai.localix~1daemon/machine",
    "/result/account/issuer",
];

fn here() -> &'static Path {
    Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/link"))
}

fn run(case: &str, body: fn(&mut Rig) -> Outcome) -> Outcome {
    let mut rig = Rig::new(Path::new(env!("CARGO_BIN_EXE_localixd")))?;
    body(&mut rig).map_err(|Failure(why)| rig.failed(&why))?;
    if !TRACED.contains(&case) {
        return Ok(());
    }
    let lines = rig.trace.lines(NOISE, IDS);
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
    anywhere::link_pair_from_anywhere_by_the_nameplate,
    anywhere::link_pairing_said_again_when_the_link_comes_up,
    anywhere::link_door_pairs_and_reopens_with_no_relay,
    pairing::link_revoked_then_opened_at_once,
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
    work::link_work_kept_in_step_with_a_client_on_the_machine,
    remote::link_remote_answers_reads_a_diff_and_types_on_in_a_terminal,
    ports::link_a_browser_reaches_a_port_of_the_machine,
    sign_in::link_sign_in_by_a_code_from_another_device,
    identity::link_machine_named_alike_on_the_machine_and_through_the_relay,
    web::link_web_page_enrolls_and_reaches_the_machine,
    web::link_web_removed_between_ticket_and_proof,
    web::link_web_page_silent_after_acc_is_cancelled,
    kept::link_web_page_gone_keeps_its_request,
    kept::link_trust_a_full_machine_declines_as_busy,
    kept::link_trust_limited_says_when_to_ask_again,
    kept::link_trust_a_dropped_link_keeps_the_request,
    declined::link_trust_a_busy_device_leaves_the_request_to_another,
    removed::link_trust_removed_with_a_role_is_cut_by_the_machine,
    granted::link_trust_a_role_given_with_the_approval_holds_before_its_answer,
    own::link_trust_the_machine_does_not_list_itself,
    local::link_local_paired_browser_opens_on_the_port,
    local::link_local_stranger_is_an_unknown_key,
    local::link_local_revoked_then_opened_at_once,
    local::link_local_another_machines_key_is_a_mismatch,
    local::link_local_needs_the_relays_subprotocol,
    by_account::link_by_account_machines_reach_each_other_unapproved,
    by_account::link_by_account_remote_off_closes_and_on_links_again,
    by_account::link_by_account_a_guests_fresh_key_is_refused,
    by_account::link_by_account_a_members_key_as_a_guest_is_refused,
    remote_set::link_remote_set_on_the_machine_alone,
);
