//! Speaking in place of typing through the whole core (`_ai.localix/voice/*`): the packs brought
//! and removed, a voice from its start to its final words, and every way it ends. The files and
//! what hears are the test's: their words come when the test gives them.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "voice/aloud.rs"]
mod aloud;
#[path = "voice/ends.rs"]
mod ends;
#[path = "voice/packs.rs"]
mod packs;
#[path = "voice/props.rs"]
mod props;
#[path = "voice/rig.rs"]
mod rig;
#[path = "voice/spoken.rs"]
mod spoken;
