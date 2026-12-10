//! The daemon's own methods, `_ai.localix/*`: how it stands to each, one row per method of the
//! extension, beside the ACP tables of `methods.rs`.

use super::{DONE, Support, done};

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
    ("_ai.localix/files/list", done("dirs first, `LIST_ENTRIES`")),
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
    ("_ai.localix/git/diff", done("unified, `GIT_DIFF_BYTES`")),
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
        done("tracked files back to the index, untracked ones deleted or to the trash"),
    ),
    (
        "_ai.localix/git/apply",
        done("one block, only while the diff has it there; `stale` when not"),
    ),
    (
        "_ai.localix/git/uncommit",
        done("`git reset --soft HEAD~1`; the first commit's branch made unborn"),
    ),
    (
        "_ai.localix/git/branch",
        done("`git switch -c` at the head"),
    ),
    ("_ai.localix/git/fetch", done("never asks at a prompt")),
    ("_ai.localix/git/pull", done("never asks at a prompt")),
    (
        "_ai.localix/git/push",
        done("to the upstream, else to the remote with `-u`; never asks at a prompt"),
    ),
    ("_ai.localix/git/init", done("`git init`")),
    (
        "_ai.localix/git/patch",
        done("against the head, untracked files by name"),
    ),
    ("_ai.localix/git/show", done("`git show --stat --patch`")),
    (
        "_ai.localix/git/repositories",
        done("three folders down, past `node_modules`, `target` and hidden folders"),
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
        done("a text, prompt, command end, exit, or an agent's settled wait; or timeout"),
    ),
    (
        "_ai.localix/terminals/clear",
        done("the history cleared, the screen kept; viewers sent it whole"),
    ),
    (
        "_ai.localix/terminals/ofProcess",
        done("the process and its ancestors, 64 at most, read by the system's port"),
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
    (
        "_ai.localix/prefs/get",
        done("every setting by key, kept in `daemon.db`; values never read"),
    ),
    (
        "_ai.localix/prefs/set",
        done("one key set, `null` removes it; bounded (`-32602`); `prefs/changed` to every client"),
    ),
    (
        "_ai.localix/projects/list",
        done(
            "kept in `daemon.db`; pinned first, then the last opened; only roots the device reads",
        ),
    ),
    (
        "_ai.localix/projects/open",
        done("the root found upward by `.git`; held warm (watch, listing) until close or gone"),
    ),
    (
        "_ai.localix/projects/close",
        done("this connection's hold let go; the last one cools the root"),
    ),
    (
        "_ai.localix/projects/pin",
        done("at most 32 pinned (`-32602` past it); `projects/changed` to every client"),
    ),
    (
        "_ai.localix/projects/forget",
        done("taken off the list, files untouched; `projects/changed` to every client"),
    ),
    (
        "_ai.localix/daemon/info",
        done("version, protocol, pid, folders, addresses, store, link and program; read anew"),
    ),
    (
        "_ai.localix/daemon/restart",
        done("`serve` only: turns waited for 30 s, then the same program run again in place"),
    ),
    (
        "_ai.localix/daemon/logs",
        done("the log file's last lines, 200 or up to 2000, at or above a level"),
    ),
    (
        "_ai.localix/daemon/logs/follow",
        done("`_ai.localix/daemon/log` as lines are written, until off or closed"),
    ),
    (
        "_ai.localix/browser/serve",
        done("this connection serves the machine's browser; the last to say so, until it closes"),
    ),
    (
        "_ai.localix/browser/call",
        done("relayed as `mcp/message` to the browser's connection, 120 s; `-32012` with none"),
    ),
    ("_ai.localix/auth/status", done("the keeper's snapshot")),
    ("_ai.localix/auth/begin", done("loopback PKCE, or device")),
    ("_ai.localix/auth/cancel", done("ended `cancelled`")),
    ("_ai.localix/auth/signOut", done("RFC 7009, then forgotten")),
    ("_ai.localix/machines/list", done("trusted, self out")),
    ("_ai.localix/trust/state", done("kept in `trust/`")),
    ("_ai.localix/trust/requests", done("held, shown")),
    ("_ai.localix/trust/approve", done("code, then add")),
    ("_ai.localix/trust/deny", done("`cancel denied`")),
    ("_ai.localix/trust/remove", done("`remove` posted")),
    ("_ai.localix/trust/rename", done("`rename` posted")),
    ("_ai.localix/trust/join", done("SAS or a key")),
    ("_ai.localix/trust/enrollKey", done("key posted")),
    ("_ai.localix/trust/reset", done("forgotten")),
];
