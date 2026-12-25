//! A sign-in under way is the owner's to see: every device reads where the sign-in stands, but
//! the address and the code of an attempt that waits reach only a device allowed
//! `account.manage`, in the status's answer and in `_ai.localix/auth/changed` alike (S1).

use super::{Keeper, Rig, attempt, chat};
use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ext::account::{AuthAttempt, AuthHow, AuthSnapshot, AuthState};
use localixd_contracts::time::Timestamp;
use localixd_contracts::wire::Open;
use localixd_core::{AccountAsk, Input};
use serde_json::json;

/// A sign-in by code that waits for the person at the issuer.
pub(super) fn waiting() -> AuthSnapshot {
    AuthSnapshot {
        state: Open::Known(AuthState::SigningIn),
        attempt: Some(AuthAttempt {
            attempt_id: attempt(),
            how: Open::Known(AuthHow::Code),
            url: "https://id.localix.ai/device?user_code=WDJB-MJHT".to_owned(),
            user_code: Some("WDJB-MJHT".to_owned()),
            expires_at: Timestamp::try_from("2026-11-28T00:10:00.000Z".to_owned()).unwrap(),
        }),
        ..AuthSnapshot::signed_out()
    }
}

/// "any device may read where the sign-in stands"
#[test]
fn any_device_reads_the_status() {
    let mut rig = Rig::new(Keeper::Runs);
    let conn = rig.client(chat());
    let status = rig
        .call(conn, "_ai.localix/auth/status", json!({}))
        .unwrap();
    assert_eq!(status, json!({ "state": "signedOut" }));
    assert!(matches!(rig.asked.as_slice(), [AccountAsk::Status]));
}

/// "a device without account.manage reads that a sign-in is under way, never its address or
/// code; the owner reads them"
#[test]
fn the_status_hides_a_pending_attempt_from_a_device_that_may_not_manage_the_account() {
    let mut rig = Rig::new(Keeper::Waits);
    let phone = rig.client(chat());
    let status = rig
        .call(phone, "_ai.localix/auth/status", json!({}))
        .unwrap();
    assert_eq!(status, json!({ "state": "signingIn" }));
    let owner = rig.client(DeviceGrant::owner());
    let status = rig
        .call(owner, "_ai.localix/auth/status", json!({}))
        .unwrap();
    assert_eq!(status["attempt"]["userCode"], "WDJB-MJHT");
    assert_eq!(
        status["attempt"]["url"],
        "https://id.localix.ai/device?user_code=WDJB-MJHT"
    );
}

/// "a change is told to every initialized client, the pending attempt only to a manager"
#[test]
fn a_change_tells_a_pending_attempt_only_to_a_device_that_manages_the_account() {
    let mut rig = Rig::new(Keeper::Runs);
    let owner = rig.client(DeviceGrant::owner());
    let phone = rig.client(chat());
    rig.feed(Input::AccountChanged(Box::new(waiting())));
    assert_eq!(rig.notes[&phone], vec![json!({ "state": "signingIn" })]);
    let told = &rig.notes[&owner];
    assert_eq!(told.len(), 1);
    assert_eq!(told[0]["attempt"]["userCode"], "WDJB-MJHT");
    assert!(told[0]["attempt"]["url"].is_string());
}
