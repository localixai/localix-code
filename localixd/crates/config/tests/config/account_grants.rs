//! The grant of a device of the account's trust log (`docs/trust.md`, "On each machine"): the
//! profile `[defaults] account_profile` names, `owner` when it names none, unless the file lists
//! the device on its own.

use super::grants::{POSIX, day, id};
use localixd_config::access::{AccessConfig, BuiltIn};
use localixd_contracts::access::{Capability, Decision};

/// "a device of the account's trust log is the owner unless the file says another profile for
/// every such device, or lists it on its own" (`docs/trust.md`)
#[test]
fn an_account_device_is_the_owner_unless_the_file_says_otherwise() {
    const MAC: &str = "34750f98bd59fcfc946da45aaabe933b";
    let account = |text: &str| {
        AccessConfig::parse(text).unwrap().account_grant(
            &id(MAC),
            "studio",
            &day("2026-11-22"),
            POSIX,
        )
    };
    let owner = account("").unwrap();
    assert_eq!(owner.name, "studio");
    assert_eq!(
        owner.decisions.of(Capability::DevicesManage),
        Decision::Allow
    );
    let chat = account("[defaults]\naccount_profile = \"chat\"\n").unwrap();
    assert_eq!(chat.decisions.of(Capability::DevicesManage), Decision::Deny);
    assert_eq!(
        chat.decisions.of(Capability::SessionsPrompt),
        Decision::Allow
    );
    let listed = format!("[devices.{MAC}]\nprofile = \"viewer\"\nname = \"desk\"\n");
    let viewer = account(&listed).unwrap();
    assert_eq!(viewer.name, "desk");
    assert_eq!(
        viewer.decisions.of(Capability::SessionsPrompt),
        Decision::Deny
    );
    let expired = format!("[devices.{MAC}]\nprofile = \"owner\"\nexpires = \"2026-01-01\"\n");
    assert_eq!(
        account(&expired),
        None,
        "an expired listing lets it in nowhere"
    );
    assert_eq!(account("[defaults]\naccount_profile = \"nobody\"\n"), None);
    assert!(BuiltIn::named("owner").is_some());
}

/// "a device of the account the machine's owner revoked gets nothing, whatever the file defines
/// under that word" (S1)
#[test]
fn a_revoked_device_of_the_account_gets_nothing() {
    const MAC: &str = "34750f98bd59fcfc946da45aaabe933b";
    let account = |text: &str| {
        AccessConfig::parse(text).unwrap().account_grant(
            &id(MAC),
            "studio",
            &day("2026-11-22"),
            POSIX,
        )
    };
    let revoked = format!("[devices.{MAC}]\nprofile = \"revoked\"\nallow = [\"sessions.read\"]\n");
    assert_eq!(account(&revoked), None);
    let defined = format!("[profiles.revoked]\nextends = \"owner\"\n\n{revoked}");
    assert_eq!(account(&defined), None, "the word is never a profile");
    let defaults = "[defaults]\naccount_profile = \"revoked\"\n";
    assert_eq!(account(defaults), None);
}
