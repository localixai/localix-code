//! What `localixd devices approve` gives the device it lets in (`docs/devices.md`): the role it
//! asks of the running `serve` with the approval, the terminal it names on the device's own line
//! when nobody narrowed the role, and the sentence that says what happened.

use std::path::Path;

use localixd_contracts::access::{Capability, Decision};
use localixd_contracts::ext::machines::MachineId;
use localixd_contracts::ext::roles::RoleGrant;
use localixd_contracts::ext::trust::TrustApproveResult;
use localixd_contracts::ids::ProfileName;

/// The role `profile` names, as an approval gives it: every folder and harness.
pub(super) fn role(profile: &str) -> Result<Box<RoleGrant>, String> {
    let profile = ProfileName::try_from(profile.to_owned()).map_err(|error| error.to_string())?;
    Ok(Box::new(RoleGrant {
        profile,
        folders: None,
        harnesses: None,
    }))
}

/// The role a device approved on this machine gets when the command names none: everything, as
/// the page's dialog gives it. Every device of the account is the person's own, let in by the code
/// they read off it; a narrower role (`--profile`) or none (`--no-role`) is theirs to name.
const JOINED_ROLE: &str = "owner";

/// Whether the approval also names the terminal for the device: only with the role nobody
/// narrowed. No built-in profile allows a shell (S1): the person's approval names it here, on the
/// device's own line, as `localixd devices allow <id> terminals.shell` would.
pub(super) const fn terminal_given(profile: Option<&str>, no_role: bool) -> bool {
    profile.is_none() && !no_role
}

/// The role an approval asks: the one named, none for `--no-role`, else [`JOINED_ROLE`].
pub(super) fn role_asked(profile: Option<&str>, no_role: bool) -> Result<Option<&str>, String> {
    match (profile, no_role) {
        (Some(_), true) => Err("--profile and --no-role ask for two things: give one".to_owned()),
        (Some(profile), false) => Ok(Some(profile)),
        (None, true) => Ok(None),
        (None, false) => Ok(Some(JOINED_ROLE)),
    }
}

/// What an approval says: the device joined, its role here or how to give it one, and its
/// terminal where the approval named it (`terminal`: allowed, or why it was not).
pub(super) fn approved(
    joined: &TrustApproveResult,
    profile: Option<&str>,
    terminal: Option<Result<(), String>>,
) -> String {
    let device = (joined.device.as_ref()).map_or("the device", MachineId::as_str);
    let here = match (profile, joined.grant_error.as_deref()) {
        (Some(_), Some(why)) => format!("its role here was not kept: {why}"),
        (Some(profile), None) => format!("it has the role {profile} here"),
        (None, _) => {
            format!("it has no role here yet: localixd devices set {device} --profile owner")
        }
    };
    let shell = match terminal {
        Some(Ok(())) => ", and may open a terminal".to_owned(),
        Some(Err(why)) => format!("; its terminal was not allowed: {why}"),
        None => String::new(),
    };
    format!("Approved: {device} is in the account's trust log; {here}{shell}.")
}

/// Names the terminal on the joined device's own line of the access file, where its role was kept.
pub(super) fn allow_terminal(
    home: &Path,
    joined: &TrustApproveResult,
) -> Option<Result<(), String>> {
    let device = joined.device.as_ref()?.as_str();
    if joined.grant_error.is_some() {
        return None;
    }
    let shell = [Capability::TerminalsShell];
    let done = crate::devices::rule_device(home, device, Decision::Allow, &shell);
    Some(done.map_err(|error| error.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_approval_gives_everything_unless_it_names_a_role_or_none() {
        assert_eq!(role_asked(None, false), Ok(Some("owner")));
        assert_eq!(role_asked(Some("work"), false), Ok(Some("work")));
        assert_eq!(role_asked(None, true), Ok(None));
        assert!(role_asked(Some("owner"), true).is_err());
    }

    #[test]
    fn a_terminal_comes_with_the_role_nobody_narrowed() {
        assert!(terminal_given(None, false));
        // A role the person named, or none, is theirs to widen: the terminal is not assumed.
        assert!(!terminal_given(Some("owner"), false));
        assert!(!terminal_given(Some("work"), false));
        assert!(!terminal_given(None, true));
    }

    #[test]
    fn an_approval_says_the_role_and_the_terminal() {
        let device = MachineId::try_from("34750f98bd59fcfc946da45aaabe933b".to_owned());
        let joined = TrustApproveResult {
            device: device.ok(),
            grant_error: None,
            meta: None,
        };
        let said = approved(&joined, Some("owner"), Some(Ok(())));
        assert!(
            said.ends_with("it has the role owner here, and may open a terminal."),
            "{said}"
        );
        let said = approved(&joined, Some("work"), None);
        assert!(said.ends_with("it has the role work here."), "{said}");
        let said = approved(&joined, Some("owner"), Some(Err("no".to_owned())));
        assert!(said.contains("its terminal was not allowed: no"), "{said}");
    }
}
