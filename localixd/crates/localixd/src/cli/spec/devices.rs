//! The `devices` group.

use localixd_contracts::access::Decision;

use super::super::Command;
use super::super::given::Given;
use super::{Arg, Opt, Spec, arg, flag, leaf, valued};
use crate::account_command::AccountCommand;
use crate::account_command::trust::TrustCommand;
use crate::devices_command::DevicesCommand;

const ID: Arg = arg("id", true, "a device id");
const PROFILE: Opt = valued(
    "--profile <profile>",
    "--profile",
    "owner, full, chat, approver, viewer, or one of yours",
);
const FOLDERS: Opt = valued(
    "--folders <list>",
    "--folders",
    "folders it is limited to, comma separated",
);
const HARNESSES: Opt = valued(
    "--harnesses <list>",
    "--harnesses",
    "agents it is limited to, comma separated",
);
const CAPABILITIES: [Arg; 2] = [
    ID,
    Arg {
        name: "capability",
        required: true,
        variadic: true,
        description: "capabilities, as localixd devices show lists them",
    },
];
/// `deny`'s arguments: a device and capabilities, or a request to join alone.
const DENIED: [Arg; 2] = [
    arg(
        "id",
        true,
        "a device id; or, alone, a request to join, by its id or its device's name",
    ),
    Arg {
        name: "capability",
        required: false,
        variadic: true,
        description: "capabilities, as localixd devices show lists them",
    },
];
const JSON: Opt = flag("--json", "as JSON");

fn rule(given: &Given, list: Decision) -> Command {
    Command::Devices(DevicesCommand::Rule {
        id: given.must(0),
        list,
        capabilities: given.args.iter().skip(1).cloned().collect(),
    })
}

fn trust(command: TrustCommand) -> Command {
    Command::Account(AccountCommand::Trust(command))
}

pub(super) const DEVICES: Spec = Spec {
    name: "devices",
    description: "your account's devices as its trust log holds them; with a command, the devices \
                  that may connect here and what each may do (access.toml)",
    args: &[],
    options: &[],
    commands: &[
        leaf(
            "trust",
            "the account's trust log: its devices, the requests to join waiting here, its \
             fingerprint; localixd devices alone says the same",
            &[],
            &[JSON],
            |given| {
                trust(TrustCommand::Show {
                    json: given.flag("--json"),
                })
            },
        ),
        leaf(
            "list",
            "every device: id, name, profile, expiry, tokens, a browser's key, last seen",
            &[],
            &[flag("--json", "as JSON")],
            |given| {
                Command::Devices(DevicesCommand::List {
                    json: given.flag("--json"),
                })
            },
        ),
        leaf(
            "show",
            "what a device may do now, every capability decided",
            &[ID],
            &[],
            |given| Command::Devices(DevicesCommand::Show { id: given.must(0) }),
        ),
        leaf(
            "add",
            "add a browser or a phone: a one-time code to type on it (the running localixd holds it \
             ten minutes); with --token, a program on the TCP port, its token shown once",
            &[arg("name", false, "what to call it (needed with --token)")],
            &[
                flag("--token", "a program with a token, not a browser"),
                PROFILE,
                FOLDERS,
                HARNESSES,
                valued(
                    "--expires <date>",
                    "--expires",
                    "the last day it may connect (YYYY-MM-DD)",
                ),
            ],
            |given| {
                Command::Devices(DevicesCommand::Add {
                    name: given.arg(0),
                    token: given.flag("--token"),
                    changes: given.changes(),
                })
            },
        ),
        leaf(
            "set",
            "change a device's name, profile, folders, agents or expiry",
            &[ID],
            &[
                valued("--name <name>", "--name", "what to call it"),
                valued("--profile <profile>", "--profile", "its profile"),
                FOLDERS,
                HARNESSES,
                valued(
                    "--expires <date>",
                    "--expires",
                    "the last day it may connect, or never",
                ),
            ],
            |given| {
                Command::Devices(DevicesCommand::Set {
                    id: given.must(0),
                    changes: given.changes(),
                })
            },
        ),
        leaf(
            "allow",
            "allow it: capabilities for one device, over its profile",
            &CAPABILITIES,
            &[],
            |given| rule(&given, Decision::Allow),
        ),
        leaf(
            "ask",
            "ask the owner first: capabilities for one device, over its profile",
            &CAPABILITIES,
            &[],
            |given| rule(&given, Decision::Ask),
        ),
        leaf(
            "deny",
            "refuse it: capabilities for one device, over its profile; with a request alone, \
             refuse that device's request to join",
            &DENIED,
            &[],
            |given| {
                if given.args.len() > 1 {
                    rule(&given, Decision::Deny)
                } else {
                    trust(TrustCommand::Deny {
                        which: given.must(0),
                    })
                }
            },
        ),
        leaf(
            "revoke",
            "remove a device, its tokens and its browser key; a running localixd closes its \
             connections",
            &[ID],
            &[],
            |given| Command::Devices(DevicesCommand::Revoke { id: given.must(0) }),
        ),
        leaf(
            "requests",
            "the devices asking to join the account: each shows its code from now on",
            &[],
            &[JSON],
            |given| {
                trust(TrustCommand::Requests {
                    json: given.flag("--json"),
                })
            },
        ),
        leaf(
            "approve",
            "approve a request by the code its device shows",
            &[arg("code", true, "the six digits the new device shows")],
            &[
                valued(
                    "--rid <rid>",
                    "--rid",
                    "the request, when more than one shows a code",
                ),
                valued(
                    "--profile <name>",
                    "--profile",
                    "its role on this machine (work, viewer, …); without it, everything and a terminal",
                ),
                flag(
                    "--no-role",
                    "no role on this machine: it is let in, and may do nothing",
                ),
            ],
            |given| {
                trust(TrustCommand::Approve {
                    code: given.must(0),
                    rid: given.value("--rid"),
                    profile: given.value("--profile"),
                    no_role: given.flag("--no-role"),
                })
            },
        ),
        leaf(
            "remove",
            "remove a device from the account's trust log: every machine closes its connections",
            &[ID],
            &[],
            |given| {
                trust(TrustCommand::Remove {
                    device: given.must(0),
                })
            },
        ),
        leaf(
            "rename",
            "rename a device in the account's trust log",
            &[ID, arg("name", true, "its new name")],
            &[],
            |given| {
                trust(TrustCommand::Rename {
                    device: given.must(0),
                    name: given.must(1),
                })
            },
        ),
        leaf(
            "enroll-key",
            "a key a machine with no screen joins with once (localixd login --enroll-key), shown \
             once",
            &[],
            &[
                valued("--label <label>", "--label", "what it is for"),
                valued(
                    "--ttl <time>",
                    "--ttl",
                    "how long it may be used: 3600, 30m, 1h; an hour unless said, a day at most",
                ),
            ],
            |given| {
                trust(TrustCommand::EnrollKey {
                    label: given.value("--label").unwrap_or_default(),
                    ttl: given.value("--ttl"),
                })
            },
        ),
        leaf(
            "join",
            "ask to join the account's devices again, approved on one of them by a code",
            &[],
            &[valued(
                "--enroll-key <key>",
                "--enroll-key",
                "join with an enrolment key, no code to type",
            )],
            |given| {
                trust(TrustCommand::Join {
                    enroll_key: given.value("--enroll-key"),
                })
            },
        ),
        leaf(
            "trust-reset",
            "forget the account's trust log kept here and read it again from the relay: after a \
             conflict or a split, once you know which log is right",
            &[],
            &[],
            |_| trust(TrustCommand::Reset),
        ),
        leaf(
            "log",
            "connections, refusals and revokes, oldest first",
            &[arg("id", false, "only this device")],
            &[],
            |given| Command::Devices(DevicesCommand::Log { id: given.arg(0) }),
        ),
    ],
    // A group reads the options it knows anywhere on the line, so `--json` is the leaves' own
    // (`devices trust --json`): on the group it would be taken from `devices list --json`.
    run: Some(|_| trust(TrustCommand::Show { json: false })),
};
