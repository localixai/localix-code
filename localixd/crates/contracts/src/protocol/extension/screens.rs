//! The machine's devices with a screen, `_ai.localix/screens/*`: how the daemon stands to each
//! method.

use crate::protocol::{Support, done};

/// One row per method of the devices'.
pub(super) const SCREENS: &[(&str, Support)] = &[
    (
        "_ai.localix/screens/list",
        done("read from `twin list` at the call; no devices and `missing` where there is none"),
    ),
    (
        "_ai.localix/screens/start",
        done("`twin up`, one at a time for a device; `screens/changed` as it begins and ends"),
    ),
    (
        "_ai.localix/screens/stop",
        done("`twin down`, suspended where the device can be; `screens/changed` after"),
    ),
    (
        "_ai.localix/screens/remove",
        done("`twin rm`, which stops one that runs; `screens/changed` after"),
    ),
    (
        "_ai.localix/screens/install",
        done("the release `data/twin.json` pins, once; `screens/changed` as its bytes come"),
    ),
    (
        "_ai.localix/screens/create",
        done("`twin create` under a name made here, one at a time for a system; then `start`"),
    ),
    (
        "_ai.localix/screens/open",
        done("local only; `twin view` behind a loopback port taken once within 10 s"),
    ),
];
