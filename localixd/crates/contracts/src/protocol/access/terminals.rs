//! What each of the terminals' methods needs, `_ai.localix/terminals/*`; a group of
//! [`super::EXTENSION_ACCESS`]. A call on an open terminal needs what opening it needed, which only
//! the terminal knows, so those rows say why they pass here (`access.rs`).

use super::super::{MethodAccess, Target};
use super::{ONLY_STOPS, needs};
use crate::access::Capability::SessionsStart;

const OPEN_TERMINAL: MethodAccess = MethodAccess::Free(
    "an open terminal's own need, decided per terminal by the terminals family (S1)",
);

/// What the terminals' methods need.
pub(super) const TERMINALS: &[(&str, MethodAccess)] = &[
    // A harness source's need; a sign-in's is `agents.login`, a shell's `terminals.shell`.
    (
        "_ai.localix/terminals/open",
        needs(SessionsStart, Target::Terminal),
    ),
    (
        "_ai.localix/terminals/list",
        MethodAccess::Free("only the terminals the device may reach, by each one's own need"),
    ),
    (
        "_ai.localix/terminals/follow",
        MethodAccess::Free("told only of the terminals the device may reach, each time"),
    ),
    ("_ai.localix/terminals/unfollow", ONLY_STOPS),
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
];
