//! Unit tests of a flow: it lives `flow` seconds from its start, and only its own state matches.

use super::Flow;
use crate::{ReturnPath, Seconds, Timestamp};
use alloc::string::String;

fn flow() -> Flow {
    Flow {
        state: String::from("state-1"),
        nonce: String::from("n"),
        verifier: String::from("v"),
        back: ReturnPath::parse(None),
        quiet: false,
        began: Timestamp::from_secs(100),
    }
}

#[test]
fn a_flow_lives_its_life_from_its_start() {
    let life = Seconds::new(600);
    assert!(flow().is_live(Timestamp::from_secs(699), life));
    assert!(!flow().is_live(Timestamp::from_secs(700), life));
}

#[test]
fn only_its_own_state_matches() {
    assert!(flow().is_state("state-1"));
    assert!(!flow().is_state("state-2"));
    assert!(!flow().is_state("state-12"));
    assert!(!flow().is_state(""));
}
