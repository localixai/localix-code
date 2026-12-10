//! What each method needs of the connection's device (S1). The core checks it in one place before
//! any handler runs. Closing only stops this client watching; the turn it would cancel as the last
//! watcher is cancelled only for a device that may cancel. A terminal is opened by what its
//! source needs (`Target::Terminal`); each call on an open one needs what opening it needed, of
//! the device that calls, which only the terminal knows: the terminals family decides it with
//! the gate's own `decision_for`, so those rows say why they pass here. A row `Only` is decided
//! by the connection's device alone (the machine's browser), refused for every other device as
//! for want of a grant.

use super::{MethodAccess, Target};
use crate::access::Capability::{
    AccountManage, AgentsLogin, DaemonUpdate, DevicesManage, FilesRead, FilesWrite, GitWrite,
    SessionsCancel, SessionsConfigure, SessionsDelete, SessionsPrompt, SessionsRead, SessionsStart,
    UsageRead,
};
use crate::ids::{BROWSER_DEVICE, LOCAL_DEVICE};

const fn needs(capability: crate::access::Capability, target: Target) -> MethodAccess {
    MethodAccess::Needs(capability, target)
}

const ONLY_STOPS: MethodAccess = MethodAccess::Free("only stops what this connection receives");

const OPEN_TERMINAL: MethodAccess = MethodAccess::Free(
    "an open terminal's own need, decided per terminal by the terminals family (S1)",
);

/// What each v2 method needs.
pub const AGENT_ACCESS_V2: &[(&str, MethodAccess)] = &[
    (
        "initialize",
        MethodAccess::Free("says who the daemon is and what this connection may do"),
    ),
    ("auth/login", needs(AgentsLogin, Target::Harness)),
    ("auth/logout", needs(AgentsLogin, Target::Harness)),
    ("session/new", needs(SessionsStart, Target::New)),
    (
        "session/set_config_option",
        needs(SessionsConfigure, Target::Option),
    ),
    ("session/prompt", needs(SessionsPrompt, Target::Session)),
    ("session/cancel", needs(SessionsCancel, Target::Session)),
    ("session/list", needs(SessionsRead, Target::Nothing)),
    ("session/delete", needs(SessionsDelete, Target::Session)),
    ("session/resume", needs(SessionsRead, Target::Open)),
    ("session/close", needs(SessionsRead, Target::Session)),
    ("tool_call/cancel", needs(SessionsCancel, Target::Session)),
    ("terminal/cancel", needs(SessionsCancel, Target::Session)),
    // What `session/new` needs, for the same folder and harness: it may start a harness to
    // learn what a session would start with, which only a device that may start one may.
    ("session/options", needs(SessionsStart, Target::New)),
    ("session/fork", needs(SessionsStart, Target::Session)),
    ("session/archive", needs(SessionsDelete, Target::Session)),
    ("session/unarchive", needs(SessionsDelete, Target::Session)),
    ("session/status", needs(SessionsRead, Target::Session)),
    ("session/set_title", needs(SessionsPrompt, Target::Session)),
    ("auth/status", needs(AgentsLogin, Target::Harness)),
    ("providers/list", needs(AgentsLogin, Target::Harness)),
    ("providers/set", needs(AgentsLogin, Target::Harness)),
    ("providers/disable", needs(AgentsLogin, Target::Harness)),
    ("mcp/message", needs(SessionsPrompt, Target::Session)),
];

/// What each method of ours needs.
pub const EXTENSION_ACCESS: &[(&str, MethodAccess)] = &[
    (
        "_ai.localix/harnesses/list",
        MethodAccess::Free("names, states and install hints: what initialize says"),
    ),
    (
        "_ai.localix/harnesses/refresh",
        needs(SessionsStart, Target::Nothing),
    ),
    (
        "_ai.localix/harnesses/available",
        needs(DaemonUpdate, Target::Nothing),
    ),
    (
        "_ai.localix/harnesses/add",
        needs(DaemonUpdate, Target::Nothing),
    ),
    (
        "_ai.localix/harnesses/remove",
        needs(DaemonUpdate, Target::Nothing),
    ),
    ("_ai.localix/files/list", needs(FilesRead, Target::Root)),
    ("_ai.localix/files/read", needs(FilesRead, Target::Root)),
    ("_ai.localix/files/write", needs(FilesWrite, Target::Root)),
    ("_ai.localix/files/watch", needs(FilesRead, Target::Root)),
    ("_ai.localix/files/unwatch", ONLY_STOPS),
    ("_ai.localix/git/status", needs(FilesRead, Target::Root)),
    ("_ai.localix/git/diff", needs(FilesRead, Target::Root)),
    ("_ai.localix/files/mkdir", needs(FilesWrite, Target::Root)),
    ("_ai.localix/files/rename", needs(FilesWrite, Target::Root)),
    ("_ai.localix/files/delete", needs(FilesWrite, Target::Root)),
    ("_ai.localix/files/search", needs(FilesRead, Target::Root)),
    ("_ai.localix/git/branches", needs(FilesRead, Target::Root)),
    ("_ai.localix/git/log", needs(FilesRead, Target::Root)),
    ("_ai.localix/git/stage", needs(GitWrite, Target::Root)),
    ("_ai.localix/git/unstage", needs(GitWrite, Target::Root)),
    ("_ai.localix/git/commit", needs(GitWrite, Target::Root)),
    ("_ai.localix/git/checkout", needs(GitWrite, Target::Root)),
    ("_ai.localix/git/discard", needs(GitWrite, Target::Root)),
    ("_ai.localix/git/apply", needs(GitWrite, Target::Root)),
    ("_ai.localix/git/uncommit", needs(GitWrite, Target::Root)),
    ("_ai.localix/git/branch", needs(GitWrite, Target::Root)),
    ("_ai.localix/git/fetch", needs(GitWrite, Target::Root)),
    ("_ai.localix/git/pull", needs(GitWrite, Target::Root)),
    ("_ai.localix/git/push", needs(GitWrite, Target::Root)),
    ("_ai.localix/git/init", needs(GitWrite, Target::Root)),
    ("_ai.localix/git/patch", needs(FilesRead, Target::Root)),
    ("_ai.localix/git/show", needs(FilesRead, Target::Root)),
    (
        "_ai.localix/git/repositories",
        needs(FilesRead, Target::Root),
    ),
    ("_ai.localix/usage/list", needs(UsageRead, Target::Nothing)),
    (
        "_ai.localix/usage/refresh",
        needs(UsageRead, Target::Nothing),
    ),
    ("_ai.localix/usage/watch", needs(UsageRead, Target::Nothing)),
    ("_ai.localix/usage/unwatch", ONLY_STOPS),
    (
        "_ai.localix/machine/info",
        MethodAccess::Free("the kind of machine: system, processor, memory, the daemon's version"),
    ),
    (
        "_ai.localix/session/rename",
        needs(SessionsPrompt, Target::Session),
    ),
    (
        "_ai.localix/session/history",
        needs(SessionsRead, Target::Session),
    ),
    (
        "_ai.localix/sessions/since",
        needs(SessionsRead, Target::Nothing),
    ),
    (
        "_ai.localix/devices/invite",
        needs(DevicesManage, Target::Nothing),
    ),
    // Every device sees its own row; the others only with devices.manage.
    (
        "_ai.localix/devices/list",
        MethodAccess::Free("its own row to any device; every row only to a manager"),
    ),
    (
        "_ai.localix/devices/revoke",
        needs(DevicesManage, Target::Nothing),
    ),
    // A harness source's need; a sign-in's is `agents.login`, a shell's `terminals.shell`.
    (
        "_ai.localix/terminals/open",
        needs(SessionsStart, Target::Terminal),
    ),
    (
        "_ai.localix/terminals/list",
        MethodAccess::Free("only the terminals the device may reach, by each one's own need"),
    ),
    ("_ai.localix/terminals/attach", OPEN_TERMINAL),
    ("_ai.localix/terminals/detach", ONLY_STOPS),
    ("_ai.localix/terminals/input", OPEN_TERMINAL),
    ("_ai.localix/terminals/resize", OPEN_TERMINAL),
    ("_ai.localix/terminals/scroll", OPEN_TERMINAL),
    // A viewer's own view: what it shows, selects, copies or finds is what attaching and
    // scrolling already show that device, so each is the terminal's own need, as `attach` is.
    ("_ai.localix/terminals/scrollTo", OPEN_TERMINAL),
    ("_ai.localix/terminals/select", OPEN_TERMINAL),
    ("_ai.localix/terminals/copy", OPEN_TERMINAL),
    ("_ai.localix/terminals/find", OPEN_TERMINAL),
    ("_ai.localix/terminals/linkAt", OPEN_TERMINAL),
    ("_ai.localix/terminals/text", OPEN_TERMINAL),
    ("_ai.localix/terminals/snapshot", OPEN_TERMINAL),
    ("_ai.localix/terminals/wait", OPEN_TERMINAL),
    ("_ai.localix/terminals/clear", OPEN_TERMINAL),
    (
        "_ai.localix/terminals/ofProcess",
        MethodAccess::Free("only a terminal the device may reach, by each one's own need"),
    ),
    ("_ai.localix/terminals/close", OPEN_TERMINAL),
    (
        "_ai.localix/models/favorites",
        MethodAccess::Free("the person's own list of starred models, one for every device"),
    ),
    (
        "_ai.localix/models/favorite",
        MethodAccess::Free("a star is a choice of the person, shared by every device"),
    ),
    (
        "_ai.localix/prefs/get",
        MethodAccess::Free("the person's own settings, one map for every device"),
    ),
    (
        "_ai.localix/prefs/set",
        MethodAccess::Free("a setting is a choice of the person, shared by every device"),
    ),
    // A project is a folder: read, pinned or forgotten as its files are read (S1), and listed
    // only where the device may read.
    (
        "_ai.localix/projects/list",
        MethodAccess::Free("only the projects whose root the device may read"),
    ),
    ("_ai.localix/projects/open", needs(FilesRead, Target::Root)),
    ("_ai.localix/projects/close", ONLY_STOPS),
    ("_ai.localix/projects/pin", needs(FilesRead, Target::Root)),
    (
        "_ai.localix/projects/forget",
        needs(FilesRead, Target::Root),
    ),
    // The daemon's folders, addresses and program, its log (what every device did) and its
    // restart (every device's connection closed) are the manager's of the machine: the owner
    // profile's alone (`full` and below have no devices.manage).
    (
        "_ai.localix/daemon/info",
        needs(DevicesManage, Target::Nothing),
    ),
    (
        "_ai.localix/daemon/restart",
        needs(DevicesManage, Target::Nothing),
    ),
    (
        "_ai.localix/daemon/logs",
        needs(DevicesManage, Target::Nothing),
    ),
    (
        "_ai.localix/daemon/logs/follow",
        needs(DevicesManage, Target::Nothing),
    ),
    // Where the machine's sign-in to the person's account stands is every device's to read (a
    // client shows it); starting one, ending one and signing out are the owner's (S1).
    (
        "_ai.localix/auth/status",
        MethodAccess::Free("where the sign-in stands; no token or code is in it"),
    ),
    (
        "_ai.localix/auth/begin",
        needs(AccountManage, Target::Nothing),
    ),
    (
        "_ai.localix/auth/cancel",
        needs(AccountManage, Target::Nothing),
    ),
    (
        "_ai.localix/auth/signOut",
        needs(AccountManage, Target::Nothing),
    ),
    // The account's machines are reached with the account's own token, so who lists them is
    // who manages the account (S1).
    (
        "_ai.localix/machines/list",
        needs(AccountManage, Target::Nothing),
    ),
    // The account's trust log decides which devices reach which: reading it, approving a device,
    // removing one and making an enrolment key are who manages devices (S1). Starting over after
    // a conflict throws away what this machine kept, so only the person at it may.
    (
        "_ai.localix/trust/state",
        needs(DevicesManage, Target::Nothing),
    ),
    (
        "_ai.localix/trust/requests",
        needs(DevicesManage, Target::Nothing),
    ),
    (
        "_ai.localix/trust/approve",
        needs(DevicesManage, Target::Nothing),
    ),
    (
        "_ai.localix/trust/deny",
        needs(DevicesManage, Target::Nothing),
    ),
    (
        "_ai.localix/trust/remove",
        needs(DevicesManage, Target::Nothing),
    ),
    (
        "_ai.localix/trust/rename",
        needs(DevicesManage, Target::Nothing),
    ),
    (
        "_ai.localix/trust/join",
        needs(DevicesManage, Target::Nothing),
    ),
    (
        "_ai.localix/trust/enrollKey",
        needs(DevicesManage, Target::Nothing),
    ),
    (
        "_ai.localix/trust/reset",
        MethodAccess::Only(
            LOCAL_DEVICE,
            "only the person at this machine forgets the trust log it kept",
        ),
    ),
    // Who serves the person's own Chrome, and who drives it, is a device's identity, not a
    // grant: a profile given to a phone must never reach the browser on the desk.
    (
        "_ai.localix/browser/serve",
        MethodAccess::Only(
            BROWSER_DEVICE,
            "only the extension the daemon was started for serves the machine's browser",
        ),
    ),
    (
        "_ai.localix/browser/call",
        MethodAccess::Only(
            LOCAL_DEVICE,
            "the person's own Chrome, with their sign-ins, is driven only from this machine",
        ),
    ),
];
