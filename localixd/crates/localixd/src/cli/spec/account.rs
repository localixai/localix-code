//! The account's commands: `login`, `logout`, `account`, `machines` (`crate::account_command`).

use super::super::Command;
use super::{Spec, arg, flag, leaf};
use crate::account_command::AccountCommand;

pub(super) const LOGIN: Spec = leaf(
    "login",
    "sign in to your Localix Account: in a browser on this machine, or with --code on any device",
    &[],
    &[flag(
        "--code",
        "a code to type on any device, for a machine with no browser",
    )],
    |given| {
        Command::Account(AccountCommand::Login {
            code: given.flag("--code"),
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

pub(super) const MACHINES: Spec = Spec {
    name: "machines",
    description: "the other machines of your Localix Account that are online, and whether each is \
                  paired here",
    args: &[],
    options: &[flag("--json", "as JSON")],
    commands: &[leaf(
        "pair",
        "pair with one by the code localixd devices add shows on it, so localixd acp --machine \
         reaches it end to end encrypted",
        &[
            arg(
                "device",
                true,
                "its device id, as localixd machines lists it",
            ),
            arg(
                "code",
                true,
                "the code, XXXX-XXXX-XXXX (any case, the dashes optional)",
            ),
        ],
        &[],
        |given| {
            Command::Account(AccountCommand::Pair {
                device: given.must(0),
                code: given.must(1),
            })
        },
    )],
    run: Some(|given| {
        Command::Account(AccountCommand::Machines {
            json: given.flag("--json"),
        })
    }),
};
