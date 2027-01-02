//! Speaking in place of typing, `_ai.localix/voice/*`: how the daemon stands to each method.

use crate::protocol::{Support, done};

/// One row per method of speaking's.
pub(super) const VOICE: &[(&str, Support)] = &[
    (
        "_ai.localix/voice/read",
        done("from memory; `voice/changed` to this connection from then on"),
    ),
    (
        "_ai.localix/voice/add",
        done(
            "answered at once; the files the daemon's own list pins, `voice/changed` as they come",
        ),
    ),
    (
        "_ai.localix/voice/remove",
        done("the download stopped, the file deleted; the program goes on hearing what it began"),
    ),
    (
        "_ai.localix/voice/languages",
        done("kept beside the files; only languages of packs that are here"),
    ),
    (
        "_ai.localix/voice/start",
        done("one a connection, four a machine, ten minutes; `machine` for a client here alone"),
    ),
    (
        "_ai.localix/voice/finish",
        done("the final words, within 30 s"),
    ),
    (
        "_ai.localix/voice/cancel",
        done("nothing kept; one that is gone is no error; a text too"),
    ),
    (
        "_ai.localix/voice/speech",
        done(
            "answered at once; the files the daemon's own list pins, `voice/changed` as they come",
        ),
    ),
    (
        "_ai.localix/voice/say",
        done(
            "one a connection, the one before ended; `voice/spoke` a sentence at a time, then `voice/spoken`",
        ),
    ),
];
