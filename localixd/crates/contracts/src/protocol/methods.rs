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
        done("from the daemon's index of every harness, newest first; `cwd` a prefix"),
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

/// The daemon's own methods, one row per method of [`crate::ext::methods::Method`].
pub const EXTENSION_METHODS_V2: &[(&str, Support)] = &[
    (
        "_ai.localix/harnesses/list",
        done("every harness with its state, versions and install hints"),
    ),
    (
        "_ai.localix/harnesses/refresh",
        done("checked again on the ask, never on a timer"),
    ),
    (
        "_ai.localix/harnesses/available",
        done("the registry fetched, each agent as this machine would take it"),
    ),
    (
        "_ai.localix/harnesses/add",
        done("in the queue of checks; its step told as `harnesses/preparing`"),
    ),
    (
        "_ai.localix/harnesses/remove",
        done("in the queue of checks; only what was added from the registry"),
    ),
    (
        "_ai.localix/files/list",
        done("folders first; at most `LIST_ENTRIES`"),
    ),
    (
        "_ai.localix/files/read",
        done("text up to `FILE_READ_BYTES`, always size and SHA-256"),
    ),
    (
        "_ai.localix/files/write",
        done("atomic; `FILE_CONFLICT` over a file changed since `base`"),
    ),
    (
        "_ai.localix/files/mkdir",
        done("with the folders above it; never over one that exists"),
    ),
    (
        "_ai.localix/files/rename",
        done("inside the root, never over an entry; a link moved as a link"),
    ),
    (
        "_ai.localix/files/delete",
        done("for good, no trash; a full folder only with `recursive`"),
    ),
    (
        "_ai.localix/files/search",
        done("git lists the files of a repository; a bounded walk elsewhere"),
    ),
    (
        "_ai.localix/files/watch",
        done("`_ai.localix/files/changed`, folded and settled"),
    ),
    ("_ai.localix/files/unwatch", DONE),
    (
        "_ai.localix/git/status",
        done("`git status --porcelain=v2`, at most `GIT_FILES` files"),
    ),
    (
        "_ai.localix/git/diff",
        done("unified, at most `GIT_DIFF_BYTES`"),
    ),
    (
        "_ai.localix/git/branches",
        done("local branches with their upstream distance"),
    ),
    ("_ai.localix/git/log", done("paged, newest first")),
    ("_ai.localix/git/stage", done("`git add -A`, literal paths")),
    (
        "_ai.localix/git/unstage",
        done("back to the head; `git rm --cached` before the first commit"),
    ),
    (
        "_ai.localix/git/commit",
        done("the person's identity and hooks; `GIT_REFUSED` when it cannot"),
    ),
    (
        "_ai.localix/git/checkout",
        done("a local branch; refused when work tree changes would be lost"),
    ),
    (
        "_ai.localix/git/discard",
        done("tracked files back to the index, untracked ones deleted"),
    ),
    (
        "_ai.localix/usage/list",
        done("what each harness last said of its windows (its `limits` in `_meta`)"),
    ),
    (
        "_ai.localix/usage/refresh",
        done("what the board holds now; nothing is read"),
    ),
    (
        "_ai.localix/usage/watch",
        done("`_ai.localix/usage/changed` when a window moves or resets"),
    ),
    ("_ai.localix/usage/unwatch", DONE),
    (
        "_ai.localix/machine/info",
        done("system, processor, memory, daemon version and uptime"),
    ),
    (
        "_ai.localix/session/rename",
        done("kept by the daemon over the harness's title; `session_info_update` to watchers"),
    ),
    (
        "_ai.localix/session/history",
        done("pages of the kept history before a tail, oldest first"),
    ),
    (
        "_ai.localix/sessions/since",
        done("the list's changes after a cursor, from memory"),
    ),
    (
        "_ai.localix/devices/invite",
        done("held by `serve` in memory ten minutes, taken by the one pairing naming it"),
    ),
    (
        "_ai.localix/devices/list",
        done("read at the call; a device's own row alone without devices.manage"),
    ),
    (
        "_ai.localix/devices/revoke",
        done("as `localixd devices revoke`; never `local` or the last owner"),
    ),
    (
        "_ai.localix/terminals/open",
        done("a PTY of its own, literal argv; at most `TERMINALS` open"),
    ),
    (
        "_ai.localix/terminals/list",
        done("the terminals the device may reach"),
    ),
    (
        "_ai.localix/terminals/attach",
        done("a full frame of the screen the daemon keeps, then the rows that change"),
    ),
    ("_ai.localix/terminals/detach", DONE),
    (
        "_ai.localix/terminals/input",
        done("key, text and paste events encoded as the program asked; at most 256 a call"),
    ),
    (
        "_ai.localix/terminals/resize",
        done("SIGWINCH to its program"),
    ),
    (
        "_ai.localix/terminals/scroll",
        done("the rows this connection is shown moved through the kept history"),
    ),
    (
        "_ai.localix/terminals/scrollTo",
        done("this connection's first row pinned to its cell, or the screen followed"),
    ),
    (
        "_ai.localix/terminals/select",
        done("start, extend, word, line, all, clear; this connection's own, pinned to cells"),
    ),
    (
        "_ai.localix/terminals/copy",
        done("this connection's selection as text, wrapped lines joined"),
    ),
    (
        "_ai.localix/terminals/find",
        done("this connection's own find, case folded unless asked; matches in its frames"),
    ),
    (
        "_ai.localix/terminals/linkAt",
        done("an OSC 8 address, or an address or path written in the cell's line"),
    ),
    (
        "_ai.localix/terminals/text",
        done("the screen or the history's last rows, 1 MiB"),
    ),
    (
        "_ai.localix/terminals/snapshot",
        done("a full frame, nothing selected"),
    ),
    (
        "_ai.localix/terminals/wait",
        done("a text, prompt, command end or exit, or timeout"),
    ),
    (
        "_ai.localix/terminals/close",
        done("its process group stopped; attached clients told `exited`"),
    ),
    (
        "_ai.localix/models/favorites",
        done("the starred models' values in the order starred, kept in `daemon.db`"),
    ),
    (
        "_ai.localix/models/favorite",
        done(
            "star or unstar one; at most 200 (`-32602` past it); `favorites_changed` to every client",
        ),
    ),
];
