//! The account's commands: `login`, `logout`, `account`, `machines` (`crate::account_command`).

use super::super::Command;
use super::{Spec, flag, leaf, valued};
use crate::account_command::AccountCommand;

pub(super) const LOGIN: Spec = leaf(
    "login",
    "sign in to your Localix Account: in a browser on this machine, or with --code on any device; \
     then this machine joins the account's devices, approved on one of them by the code it shows",
    &[],
    &[
        flag(
            "--code",
            "a code to type on any device, for a machine with no browser",
        ),
        valued(
            "--enroll-key <key>",
            "--enroll-key",
            "join with an enrolment key (localixd devices enroll-key on a device of the account), \
             no code to type; or LOCALIXD_ENROLL_KEY",
        ),
    ],
    |given| {
        Command::Account(AccountCommand::Login {
            code: given.flag("--code"),
            enroll_key: given.value("--enroll-key"),
        })
    },
);

pub(super) const LOGOUT: Spec = leaf(
    "logout",
    "sign out of your Localix Account here, and at the account server when it can be reached",
    &[],
    &[],
    |_| Command::Account(AccountCommand::Logout),
);

pub(super) const ACCOUNT: Spec = leaf(
    "account",
    "which Localix Account this machine is signed in to",
    &[],
    &[],
    |_| Command::Account(AccountCommand::Show),
);

pub(super) const MACHINES: Spec = leaf(
    "machines",
    "the other machines of your Localix Account that are online and in its trust log; \
     localixd acp --machine <id> reaches one",
    &[],
    &[flag("--json", "as JSON")],
    |given| {
        Command::Account(AccountCommand::Machines {
            json: given.flag("--json"),
        })
    },
);
