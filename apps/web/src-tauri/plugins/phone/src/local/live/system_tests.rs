//! Tests of the prepared system passed from one server's run to another's.

use std::io;
use std::sync::mpsc;
use std::thread;

use super::super::tests::{SOON, begun, phase, shelf, stop};
use super::super::{End, Phase};
use super::*;
use crate::local::plan::Agent;

#[test]
fn a_wait_for_the_system_ends_as_its_server_is_stopped_or_removed() -> io::Result<()> {
    for removed in [false, true] {
        let (_scratch, shelf, first) = shelf("system-wait")?;
        let second = shelf.create("y", &[Agent::Claude], 6)?.id;
        let fleet = Fleet::default();
        let has = begun(&fleet, &shelf, &first)?;
        let held = fleet.hold(&has, || ());
        assert!(held.is_some());
        let run = begun(&fleet, &shelf, &second)?;
        let (tell, told) = mpsc::channel();
        let (end, ended) = mpsc::channel();
        let got = thread::scope(|scope| {
            scope.spawn(|| {
                let got = fleet.hold(&run, || {
                    let _ = tell.send(());
                });
                let _ = end.send(got.is_some());
            });
            let _ = told.recv_timeout(SOON);
            if removed {
                fleet.removing(&second);
            } else {
                stop(&fleet, &second);
            }
            let got = ended.recv_timeout(SOON);
            // What it waited for, so a wait that does not end fails the test and never hangs it.
            drop(held);
            got
        });
        assert_eq!(got, Ok(false), "removed: {removed}");
        fleet.end(&shelf, &run, End::Halted);
        assert_eq!(phase(&fleet, &second), Some(Phase::Stopped));
        assert_eq!(phase(&fleet, &first), Some(Phase::Installing));
        assert!(fleet.hold(&has, || ()).is_some(), "it is free");
    }
    Ok(())
}

#[test]
fn the_system_is_one_runs_at_a_time_and_a_stopped_one_never_takes_it() -> io::Result<()> {
    let (_scratch, shelf, first) = shelf("system-passed")?;
    let second = shelf.create("y", &[Agent::Claude], 6)?.id;
    let fleet = Fleet::default();
    let has = begun(&fleet, &shelf, &first)?;
    let run = begun(&fleet, &shelf, &second)?;
    let held = fleet.hold(&has, || ());
    let (tell, told) = mpsc::channel();
    let (end, ended) = mpsc::channel();
    let (early, got) = thread::scope(|scope| {
        scope.spawn(|| {
            let got = fleet.hold(&run, || {
                let _ = tell.send(());
            });
            let _ = end.send(got.is_some());
        });
        let waits = told.recv_timeout(SOON);
        let early = waits.map(|()| ended.try_recv().is_ok());
        drop(held);
        (early, ended.recv_timeout(SOON))
    });
    assert_eq!(early, Ok(false), "two runs had it at once");
    assert_eq!(got, Ok(true), "it was let go");
    stop(&fleet, &second);
    assert!(fleet.hold(&run, || ()).is_none(), "its run is to end");
    Ok(())
}
