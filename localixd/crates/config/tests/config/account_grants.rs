//! The grant of a device of the account's trust log (`docs/trust.md`, "On each machine"): none
//! here until the machine gives it a role, by listing it or by `[defaults] account_profile`;
//! the built-in `work` profile; and the person's shell, asked by default of any device with a
//! role.

use super::grants::{POSIX, day, id};
use localixd_config::access::{AccessConfig, BuiltIn};
use localixd_contracts::access::{Capability, Decision};

const MAC: &str = "34750f98bd59fcfc946da45aaabe933b";

fn account(text: &str) -> Option<localixd_contracts::access::DeviceGrant> {
    AccessConfig::parse(text)
        .unwrap()
        .account_grant(&id(MAC), "studio", &day("2026-11-22"), POSIX)
}

/// "a device of the account the file does not list connects with no role: every capability
/// refused, the grant saying so" (A2)
#[test]
fn an_unlisted_device_of_the_account_has_no_role() {
    let none = account("").unwrap();
    assert!(none.has_no_role());
    assert_eq!(none.name, "studio");
    for capability in Capability::ALL {
        assert_eq!(
            none.decisions.of(capability),
            Decision::Deny,
            "{capability:?}"
        );
    }
}

/// "`[defaults] account_profile` still gives every device of the account a role, or the file
/// lists one on its own" (A2)
#[test]
fn a_default_or_a_listing_gives_a_device_of_the_account_its_role() {
    let chat = account("[defaults]\naccount_profile = \"chat\"\n").unwrap();
    assert!(!chat.has_no_role());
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

/// "`work` is a day's work in the device's folders: no administration, no agent's sign-in, no
/// local program, no shell, no computer" (A1)
#[test]
fn work_allows_a_days_work_and_nothing_more() {
    use Capability::{
        FilesRead, FilesWrite, FsBrowse, GitWrite, SessionsApprove, SessionsCancel,
        SessionsConfigure, SessionsPrompt, SessionsRead, SessionsStart, UsageRead,
    };
    let work = BuiltIn::named("work").unwrap();
    let allowed = [
        SessionsRead,
        SessionsPrompt,
        SessionsApprove,
        SessionsCancel,
        SessionsStart,
        SessionsConfigure,
        FsBrowse,
        FilesRead,
        FilesWrite,
        GitWrite,
        UsageRead,
    ];
    for capability in Capability::ALL {
        assert_eq!(
            work.allows(capability),
            allowed.contains(&capability),
            "{capability:?}"
        );
    }
}

/// "a device with a role asks for the person's shell unless its lines say allow or deny" (A4)
#[test]
fn the_shell_is_asked_of_a_device_with_a_role_unless_it_says_otherwise() {
    let listed = |extra: &str| format!("[devices.{MAC}]\nprofile = \"work\"\n{extra}");
    let shell = |text: &str| {
        account(text)
            .unwrap()
            .decisions
            .of(Capability::TerminalsShell)
    };
    assert_eq!(shell(&listed("")), Decision::Ask);
    assert_eq!(
        shell(&listed("allow = [\"terminals.shell\"]\n")),
        Decision::Allow
    );
    assert_eq!(
        shell(&listed("deny = [\"terminals.shell\"]\n")),
        Decision::Deny
    );
    assert_eq!(
        shell("[defaults]\naccount_profile = \"chat\"\n"),
        Decision::Ask
    );
    assert_eq!(shell(""), Decision::Deny, "no role, no shell");
}

/// "a device of the account the machine's owner revoked gets nothing, whatever the file defines
/// under that word" (S1)
#[test]
fn a_revoked_device_of_the_account_gets_nothing() {
    let revoked = format!("[devices.{MAC}]\nprofile = \"revoked\"\nallow = [\"sessions.read\"]\n");
    assert_eq!(account(&revoked), None);
    let defined = format!("[profiles.revoked]\nextends = \"owner\"\n\n{revoked}");
    assert_eq!(account(&defined), None, "the word is never a profile");
    let defaults = "[defaults]\naccount_profile = \"revoked\"\n";
    assert_eq!(account(defaults), None);
}
