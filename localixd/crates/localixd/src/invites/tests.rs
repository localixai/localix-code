//! The invites: an invite is taken once whether its pairing succeeds or not, runs
//! out at use against its own moment, and names only a profile `access.toml` can grant.

use localixd_contracts::ext::devices::{DevicesInviteParams, INVITE_MS};
use localixd_contracts::ids::DeviceId;
use serde_json::json;
use tempfile::TempDir;

use super::Invites;

const NOW: u64 = 1_764_288_000_000;

fn invite(profile: Option<&str>) -> DevicesInviteParams {
    let mut value = json!({ "nameplate": "0".repeat(32), "psk": "1".repeat(64) });
    if let Some(profile) = profile {
        value["profile"] = json!(profile);
    }
    serde_json::from_value(value).unwrap()
}

fn invites(home: &TempDir) -> Invites {
    Invites::new(home.path().to_path_buf())
}

#[test]
fn an_invite_is_taken_once() {
    let home = TempDir::new().unwrap();
    let mut held = invites(&home);
    let until = held.add(invite(None), &DeviceId::local(), NOW).unwrap();
    assert_eq!(until.unix_millis(), Some(NOW + INVITE_MS));
    let taken = held.take(&"0".repeat(32), NOW + 1).unwrap();
    assert_eq!(taken.profile, "chat");
    assert_eq!(taken.psk, [0x11; 32]);
    assert_eq!(taken.by, DeviceId::local());
    assert!(held.take(&"0".repeat(32), NOW + 2).is_none());
}

#[test]
fn an_invite_runs_out_at_use() {
    let home = TempDir::new().unwrap();
    let mut held = invites(&home);
    held.add(invite(Some("viewer")), &DeviceId::local(), NOW)
        .unwrap();
    assert_eq!(held.held(NOW + INVITE_MS - 1).len(), 1);
    // Taken at its moment, it has run out, and is gone all the same.
    assert!(held.take(&"0".repeat(32), NOW + INVITE_MS).is_none());
    assert_eq!(held.held(NOW).len(), 0);
}

#[test]
fn a_profile_access_does_not_know_is_refused() {
    let home = TempDir::new().unwrap();
    let mut held = invites(&home);
    let refused = held.add(invite(Some("nope")), &DeviceId::local(), NOW);
    assert_eq!(refused.unwrap_err(), "no profile nope in access.toml");
    let toml = "[profiles.nope]\nextends = \"chat\"\n";
    std::fs::write(home.path().join("access.toml"), toml).unwrap();
    assert!(
        held.add(invite(Some("nope")), &DeviceId::local(), NOW)
            .is_ok()
    );
}

#[test]
fn the_held_invites_are_said_with_the_time_they_have_left() {
    let home = TempDir::new().unwrap();
    let mut held = invites(&home);
    held.add(invite(None), &DeviceId::local(), NOW).unwrap();
    assert_eq!(held.held(NOW + 1000), [("0".repeat(32), INVITE_MS - 1000)]);
    assert!(
        held.held(NOW + INVITE_MS).is_empty(),
        "run out at its moment"
    );
    held.add(invite(None), &DeviceId::local(), NOW).unwrap();
    held.take(&"0".repeat(32), NOW + 1);
    assert!(held.held(NOW + 2).is_empty(), "taken, never said again");
}
