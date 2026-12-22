//! An invite holds while its giver may manage devices (`crate::devices::enrol`, S1): allowed or
//! asked each time, it pairs; denied, or let in no more, it pairs nobody and nothing is written.

use localixd_contracts::ids::DeviceId;

use super::super::{NotEnrolled, enrol, read_view};
use super::{ACCESS_FILE, KEY, OTHER, browser, env, read};
use crate::invites::HeldInvite;

fn given_by(by: &DeviceId) -> HeldInvite {
    HeldInvite {
        psk: [1; 32],
        profile: "chat".to_owned(),
        name: None,
        until: u64::MAX,
        by: by.clone(),
    }
}

#[test]
fn an_invite_pairs_while_its_giver_may_manage_devices() {
    for (line, pairs) in [
        ("profile = \"owner\"", true),
        ("profile = \"chat\"\nask = [\"devices.manage\"]", true),
        ("profile = \"chat\"", false),
        ("profile = \"owner\"\nexpires = \"2020-01-01\"", false),
    ] {
        let home = tempfile::tempdir().unwrap();
        let giver = browser(home.path(), &KEY, "owner").unwrap();
        let access = format!("[devices.{giver}]\n{line}\n");
        std::fs::write(home.path().join(ACCESS_FILE), &access).unwrap();
        let env = env();
        let answered = enrol((home.path(), &env), (&OTHER, "Phone"), &given_by(&giver));
        if pairs {
            let view = read_view(home.path(), &env).unwrap();
            assert_eq!(view.device_of(&OTHER), Ok(answered.unwrap()), "{line}");
        } else {
            assert!(
                matches!(&answered, Err(NotEnrolled::Giver(by)) if *by == giver),
                "{line}: {answered:?}"
            );
            assert_eq!(read(home.path(), ACCESS_FILE), access);
        }
    }
}
