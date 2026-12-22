//! Which methods the daemon serves and answers. The daemon
//! is a v2 agent to its clients and a v2 client to its harnesses; it takes the unstable draft so
//! that `session.options` and `session/new`'s `configOptions` arrive, and every unstable piece is
//! decided like the rest.

use super::{DONE, Support, UNSTABLE, done, todo};

/// What the daemon answers as a v2 agent.
pub const AGENT_METHODS_V2: &[(&str, Support)] = &[
    (
        "initialize",
        done("`info`, `capabilities`; v1 through the translator, 0 answered `-32022`"),
    ),
    (
        "auth/login",
        todo("`initialize` offers no `authMethods`, so no client asks it (ACP); `-32601`"),
    ),
    (
        "auth/logout",
        todo("as `auth/login`: offered with a harness's sign-in methods, `agents.login` (S1)"),
    ),
    (
        "session/new",
        done(
            "`configOptions` (the daemon picker), `availableCommands`; initial values set in turn",
        ),
    ),
    (
        "session/set_config_option",
        done("`id` and `boolean` values"),
    ),
    (
        "session/prompt",
        done("answered with the `messageId` at once; the turn lives in `state_update`"),
    ),
    (
        "session/cancel",
        done("the harness ends the turn with an idle `state_update`"),
    ),
    (
        "session/list",
        done("the sessions the daemon made, from its index, newest first; `cwd` a prefix"),
    ),
    ("session/delete", DONE),
    (
        "session/resume",
        done("history replayed to the asker alone, then `replay_complete`"),
    ),
    ("session/close", DONE),
    (
        "tool_call/cancel",
        done("passed to the session's harness, its answer back; `-32602` for one not open"),
    ),
    (
        "terminal/cancel",
        done("passed to the session's harness, its answer back; `-32602` for one not open"),
    ),
    (
        "session/options",
        done("the picker a `session/new` would give; the harness asked if it offers it"),
    ),
    ("session/fork", UNSTABLE),
    ("session/archive", UNSTABLE),
    ("session/unarchive", UNSTABLE),
    ("session/status", UNSTABLE),
    (
        "session/set_title",
        todo("`_ai.localix/session/rename` does it until this is stable"),
    ),
    ("auth/status", UNSTABLE),
    ("providers/list", UNSTABLE),
    ("providers/set", UNSTABLE),
    ("providers/disable", UNSTABLE),
    (
        "mcp/message",
        done("a harness's call of an `acp` server, to the client that last declared it"),
    ),
];

/// What the daemon answers as a v2 client of a harness.
pub const CLIENT_METHODS_V2: &[(&str, Support)] = &[
    (
        "session/request_permission",
        done("put to every watcher; the first answer wins"),
    ),
    (
        "session/update",
        done("our session ids, our `_meta` only, options folded into the picker"),
    ),
    (
        "elicitation/create",
        done("tied to a session, to its watchers; to a request, to the client it was made for"),
    ),
    (
        "elicitation/complete",
        done("to the watchers of the link's session, or the client of a tied link"),
    ),
    ("auth/status_update", UNSTABLE),
    (
        "mcp/message",
        todo("harnesses are given the bridge's `http` server"),
    ),
];

/// The methods both sides handle.
pub const PROTOCOL_METHODS_V2: &[(&str, Support)] = &[(
    "$/cancel_request",
    done(
        "from a client: its own call passed to a harness (`auth/*`, `providers/*`) is cancelled \
         there and answered `-32800` at once, as is one of a client that left; from a harness: \
         its question withdrawn from every client it was put to, answered `-32800`; from the \
         daemon: a question withdrawn from clients who did not answer or that a harness withdrew",
    ),
)];
