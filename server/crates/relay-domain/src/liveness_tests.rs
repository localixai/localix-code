//! Unit tests of liveness: pings every `ping`, silence ends the socket, a frame heard puts the
//! silence back.

use super::{Due, Liveness, Timing};
use crate::{Moment, Span};

const TIMING: Timing = Timing {
    ping: Span::from_secs(15),
    silence: Span::from_secs(60),
};

fn at(secs: u64) -> Moment {
    Moment::from_millis(secs * 1000)
}

#[test]
fn a_quiet_socket_is_pinged_every_interval_and_ends_after_the_silence() {
    let mut live = Liveness::new(TIMING, at(0));
    assert_eq!(live.next_due(), at(15));
    assert_eq!(live.due(at(14)), None);
    for secs in [15, 30, 45] {
        assert_eq!(live.due(at(secs)), Some(Due::Ping));
        assert_eq!(live.next_due(), at(secs + 15).min(at(60)));
    }
    assert_eq!(live.due(at(60)), Some(Due::Silent));
}

#[test]
fn a_frame_heard_moves_the_silence_but_not_the_pings() {
    let mut live = Liveness::new(TIMING, at(0));
    assert_eq!(live.due(at(15)), Some(Due::Ping));
    live.heard(at(16));
    assert_eq!(live.next_due(), at(30));
    for secs in [30, 45, 60, 75] {
        assert_eq!(live.due(at(secs)), Some(Due::Ping));
    }
    assert_eq!(live.due(at(76)), Some(Due::Silent));
}
