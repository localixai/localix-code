//! The command line read into a command: an approval's role, and numbers read as a negative.

use super::*;

/// "`devices approve` gives the device that joins `work` here, `--profile` another,
/// `--no-role` none"
#[test]
fn approve_takes_a_profile_or_none() {
    use crate::account_command::AccountCommand;
    use crate::account_command::trust::TrustCommand;
    for (extra, asked) in [
        (&[][..], (None, false)),
        (&["--profile", "owner"][..], (Some("owner"), false)),
        (&["--no-role"][..], (None, true)),
    ] {
        let args: Vec<String> = ["devices", "approve", "482913"]
            .iter()
            .chain(extra)
            .map(|each| (*each).to_owned())
            .collect();
        let Outcome::Run(command) = parse(&super::super::spec::ROOT, args) else {
            panic!("devices approve {extra:?} does not parse");
        };
        let Command::Account(AccountCommand::Trust(TrustCommand::Approve {
            code,
            profile,
            no_role,
            ..
        })) = *command
        else {
            panic!("not an approval: {command:?}");
        };
        assert_eq!(
            (code.as_str(), (profile.as_deref(), no_role)),
            ("482913", asked)
        );
    }
}

#[test]
fn negative_numbers_are_read_as_commander_reads_them() {
    for yes in ["-5", "-.5", "-1.25", "-1e3", "-2E-7", "-0"] {
        assert!(negative_number(yes), "{yes}");
    }
    for no in ["-", "-.", "-e3", "-1e", "-1.", "-x", "--5", "-5a", "-1e+"] {
        assert!(!negative_number(no), "{no}");
    }
}
