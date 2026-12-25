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
#[path = "link/another_log.rs"]
mod another_log;
#[path = "link/anywhere.rs"]
mod anywhere;
#[path = "link/browser.rs"]
mod browser;
#[path = "link/by_account.rs"]
mod by_account;
#[path = "link/declined.rs"]
mod declined;
#[path = "link/files.rs"]
mod files;
#[path = "link/granted.rs"]
mod granted;
#[path = "link/identity.rs"]
mod identity;
#[path = "link/kept.rs"]
mod kept;
#[path = "link/key_first.rs"]
mod key_first;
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
#[cfg(unix)]
#[path = "link/screens.rs"]
mod screens;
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

#[cfg(unix)]
#[test]
fn link_a_browser_sees_and_touches_a_screen_of_the_machine() {
    check(
        "link_a_browser_sees_and_touches_a_screen_of_the_machine",
        screens::link_a_browser_sees_and_touches_a_screen_of_the_machine,
    );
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
    pairing::link_a_code_ends_with_the_device_that_made_it,
    pairing::link_a_silent_pairing_opens_by_the_grant_as_it_is_then,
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
    another_log::link_trust_an_enrolment_key_joins_its_own_log_alone,
    another_log::link_trust_an_enrolment_key_takes_a_machine_out_of_another_log,
    another_log::link_trust_a_key_left_out_of_another_log_joins_nothing,
    another_log::link_trust_a_device_given_a_key_of_another_log_is_told,
    another_log::link_trust_a_key_with_the_log_unread_leaves_no_request,
    another_log::link_trust_a_sign_in_with_a_key_asks_nothing_on_its_own,
    key_first::link_trust_a_key_with_no_serve_signs_nothing_in,
    key_first::link_trust_a_mistyped_key_signs_nothing_in,
    key_first::link_trust_a_key_is_known_though_its_login_was_cut,
    key_first::link_trust_a_key_for_another_account_is_known_too,
    key_first::link_trust_a_plain_login_asks_after_a_key_that_failed,
    key_first::link_by_account_a_key_changes_nothing,
    trust::link_trust_remove_cuts_a_session,
    trust::link_trust_unread_is_said,
    lies::link_trust_rollback_is_refused,
    lies::link_trust_split_is_found,
    lies::link_trust_a_split_does_not_hold_back_a_removal,
    lies::link_trust_a_conflict_is_found_under_a_split,
    lies::link_trust_no_device_is_approved_under_a_split,
    work::link_work_kept_in_step_with_a_client_on_the_machine,
    remote::link_remote_answers_reads_a_diff_and_types_on_in_a_terminal,
    ports::link_a_browser_reaches_a_port_of_the_machine,
    ports::link_a_port_closes_as_the_shell_is_denied,
    ports::link_a_port_says_its_server_closed_while_the_browser_keeps_it,
    files::link_a_browser_reads_a_file_from_any_place,
    files::link_a_file_comes_no_faster_than_the_browser_lets_it,
    files::link_a_file_is_refused_as_files_read_refuses_it,
    files::link_a_file_ends_as_the_right_to_read_it_is_taken,
    files::link_a_file_cut_short_is_said,
    sign_in::link_sign_in_by_a_code_from_another_device,
    identity::link_machine_named_alike_on_the_machine_and_through_the_relay,
    web::link_web_page_enrolls_and_reaches_the_machine,
    web::link_web_removed_between_ticket_and_proof,
    web::link_web_page_silent_after_acc_is_cancelled,
    kept::link_web_page_gone_keeps_its_request,
    kept::link_trust_a_full_machine_declines_as_busy,
    kept::link_trust_limited_says_when_to_ask_again,
    kept::link_trust_a_dropped_link_keeps_the_request,
    kept::link_trust_a_link_cut_without_a_close_asks_again,
    declined::link_trust_a_busy_device_leaves_the_request_to_another,
    removed::link_trust_removed_with_a_role_is_cut_by_the_machine,
    removed::link_trust_removing_a_device_cancels_unused_keys,
    removed::link_trust_a_removed_devices_role_does_not_come_back,
    removed::link_trust_a_role_goes_with_a_removal_read_late,
    granted::link_trust_a_role_given_with_the_approval_holds_before_its_answer,
    own::link_trust_the_machine_does_not_list_itself,
    local::link_local_paired_browser_opens_on_the_port,
    local::link_local_stranger_is_an_unknown_key,
    local::link_local_revoked_then_opened_at_once,
    local::link_local_another_machines_key_is_a_mismatch,
    local::link_local_needs_the_relays_subprotocol,
    local::link_local_takes_no_frame_past_a_record,
    by_account::link_by_account_machines_reach_each_other_unapproved,
    by_account::link_by_account_remote_off_closes_and_on_links_again,
    by_account::link_by_account_a_guests_fresh_key_is_refused,
    by_account::link_by_account_a_members_key_as_a_guest_is_refused,
    by_account::link_by_account_a_former_accounts_log_is_dropped,
    remote_set::link_remote_set_on_the_machine_alone,
);
