//! The terminals' methods, `_ai.localix/terminals/*`: how the daemon stands to each, one row per
//! method; a group of [`super::EXTENSION_METHODS_V2`].

use super::super::{DONE, Support, done};

/// The terminals' methods.
pub(super) const TERMINALS: &[(&str, Support)] = &[
    (
        "_ai.localix/terminals/open",
        done("a PTY of its own, literal argv; at most `TERMINALS` running (`-32015`)"),
    ),
    (
        "_ai.localix/terminals/list",
        done("the terminals the device may reach"),
    ),
    (
        "_ai.localix/terminals/follow",
        done("what every terminal it may reach says, without its screen"),
    ),
    ("_ai.localix/terminals/unfollow", DONE),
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
];
