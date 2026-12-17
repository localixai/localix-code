//! The account's commands: `login`, `logout`, `account`, `machines`, `remote`
//! (`crate::account_command`).

use super::super::Command;
use super::{Spec, flag, leaf, valued};
use crate::account_command::{AccountCommand, RemoteCommand};

pub(super) const LOGIN: Spec = leaf(
    "login",
    "sign in to your Localix Account: in a browser on this machine, or with --code on any device; \
     your other devices signed in to it then reach this machine once remote access is on \
     (localixd remote on)",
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
    "the other machines of your Localix Account that are online (by the log: those in its \
     trust log); localixd acp --machine <id> reaches one",
    &[],
    &[flag("--json", "as JSON")],
    |given| {
        Command::Account(AccountCommand::Machines {
            json: given.flag("--json"),
        })
    },
);

/// `remote on|off|status`: remote access on this machine (`docs/link.md`, "Remote access").
pub(super) const REMOTE: Spec = Spec {
    name: "remote",
    description: "remote access: whether your other devices signed in to your account reach this \
                  machine through the relay",
    args: &[],
    options: &[],
    commands: &[
        leaf(
            "on",
            "turn remote access on: this machine links to the relay while it is signed in",
            &[],
            &[],
            |_| Command::Account(AccountCommand::Remote(RemoteCommand::On)),
        ),
        leaf(
            "off",
            "turn remote access off: the relay is told, the link closes; this machine stays in \
             your account's list, shown as off",
            &[],
            &[],
            |_| Command::Account(AccountCommand::Remote(RemoteCommand::Off)),
        ),
        leaf(
            "status",
            "whether remote access is on, and what the link is doing",
            &[],
            &[],
            |_| Command::Account(AccountCommand::Remote(RemoteCommand::Status)),
        ),
    ],
    run: None,
};
