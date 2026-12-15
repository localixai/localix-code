//! The person's work (`_ai.localix/work/*`, D5, S1): tasks made, read, renamed, archived and
//! restored by clients of the machine, each change written through with its receipt before it is
//! answered and told; the same operation sent again answered as the first time; a stale revision
//! refused with the task now; a device that may not read a project neither reads nor hears its
//! tasks. The core in process, the store answered by the rig.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "sessions/rig.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod rig;
#[path = "sessions/seen.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod seen;

#[path = "work/kit.rs"]
mod kit;

#[path = "work/basics.rs"]
mod basics;
#[path = "work/board.rs"]
mod board;
#[path = "work/board_props.rs"]
mod board_props;
#[path = "work/board_review.rs"]
mod board_review;
#[path = "work/board_rules.rs"]
mod board_rules;
#[path = "work/chat.rs"]
mod chat;
#[path = "work/export.rs"]
mod export;
#[path = "work/gone.rs"]
mod gone;
#[path = "work/links.rs"]
mod links;
#[path = "work/props.rs"]
mod props;
#[path = "work/race.rs"]
mod race;
#[path = "work/since.rs"]
mod since;
