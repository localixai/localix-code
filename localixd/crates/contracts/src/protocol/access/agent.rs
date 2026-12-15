//! What each ACP v2 method needs of the connection's device (S1): the agent side's table, beside
//! the extension's in `access.rs`.

use super::super::{MethodAccess, Target};
use super::needs;
use crate::access::Capability::{
    AgentsLogin, SessionsCancel, SessionsConfigure, SessionsDelete, SessionsPrompt, SessionsRead,
    SessionsStart,
};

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
