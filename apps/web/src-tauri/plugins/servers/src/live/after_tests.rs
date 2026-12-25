//! Tests of what a person asks in the moment between a server's end and what follows it.

use std::io;

use super::super::tests::{begun, phase, shelf, stop};
use super::super::{End, Fleet, Step};
use super::*;

/// The caller does what follows an end a moment after it: what a person asks in between counts.
#[test]
fn what_is_asked_between_an_end_and_what_follows_it_is_not_lost() -> io::Result<()> {
    for asked_again in [false, true] {
        let (_scratch, shelf, id) = shelf("after-between")?;
        let fleet = Fleet::default();
        let run = begun(&fleet, &shelf, &id)?;
        stop(&fleet, &id);
        let ask = |then| {
            let waits = fleet.change(&id, |live| live.once_stopped(then));
            waits.is_some_and(|(waits, _)| waits.is_ok_and(|waits| waits))
        };
        assert!(ask(After::Start));
        let then = fleet.end(&shelf, &run, End::Halted);
        assert_eq!(then.map(|(then, _)| then), Some(Some(After::Start)));
        stop(&fleet, &id);
        assert_eq!(
            fleet.begin(&shelf, &id, &[Step::Start]),
            None,
            "Stop is lost"
        );
        assert!(fleet.service().is_some(), "it is not at rest yet");
        let again = asked_again.then_some(After::Repair);
        if let Some(then) = again {
            assert!(ask(then), "{then:?} is lost");
        }
        let next = fleet.change(&id, Live::followed).map(|(next, _)| next);
        assert_eq!(next, Some(again));
        assert_eq!(phase(&fleet, &id), Some(Phase::Stopped));
        assert_eq!(fleet.service().is_some(), asked_again);
        if asked_again {
            begun(&fleet, &shelf, &id)?;
        }
    }
    Ok(())
}
