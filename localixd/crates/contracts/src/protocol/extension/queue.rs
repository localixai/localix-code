//! The sessions' queues' methods, `_ai.localix/queue/*`: how the daemon stands to each, one row per
//! method; a group of [`super::EXTENSION_METHODS_V2`].

use super::super::{Support, done};

/// The queues' methods.
pub(super) const QUEUE: &[(&str, Support)] = &[
    (
        "_ai.localix/queue/put",
        done("kept in `daemon.db` before the answer; one key, one prompt; `queue/changed`"),
    ),
    ("_ai.localix/queue/get", done("one prompt whole")),
    (
        "_ai.localix/queue/remove",
        done("says whether it was still there; one on its way is not taken back"),
    ),
    (
        "_ai.localix/queue/now",
        done("first in the queue, the turn stopped for it (`sessions.cancel` then)"),
    ),
    ("_ai.localix/queue/resume", done("a queue goes on")),
];
