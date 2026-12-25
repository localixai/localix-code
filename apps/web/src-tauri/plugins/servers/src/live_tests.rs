//! Tests of a server stopped or removed at any moment of its setup and its start: the runner's
//! walk over steps that write as the phone's do, in a folder, with no phone.

use std::fs;
use std::io;
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

use super::*;
use crate::scratch::Scratch;

const PLAN: [Step; 4] = [Step::System, Step::Localixd, Step::Setup, Step::Start];

/// A serve that ended badly, `last` its last line.
pub(super) fn bye(last: &str) -> Bye {
    Bye {
        clean: false,
        last: last.to_owned(),
    }
}
pub(super) const SOON: Duration = Duration::from_secs(5);

/// A shelf with one server on it.
pub(super) fn shelf(what: &str) -> io::Result<(Scratch, Shelf, String)> {
    let scratch = Scratch::new(what)?;
    let shelf = Shelf::new(scratch.path());
    let id = shelf.create("x", 5)?.id;
    Ok((scratch, shelf, id))
}

pub(super) fn begun(fleet: &Fleet, shelf: &Shelf, id: &str) -> io::Result<Run> {
    fleet
        .begin(shelf, id, &PLAN)
        .ok_or_else(|| io::Error::other("no run began"))
}

fn halted(fleet: &Fleet, run: &Run) -> bool {
    fleet
        .lock()
        .get(&run.id)
        .is_none_or(|live| live.halted(run))
}

pub(super) fn stop(fleet: &Fleet, id: &str) -> Option<u32> {
    fleet.change(id, Live::stop).and_then(|(pid, _)| pid)
}

pub(super) fn phase(fleet: &Fleet, id: &str) -> Option<Phase> {
    fleet.lock().get(id).map(|live| live.phase)
}

/// Runs `PLAN` for `id` as the runner does, each step writing into the server's folder; the first
/// tells that it began and ends once `on` says so. What was taken comes back.
fn installing(
    fleet: &Fleet,
    shelf: &Shelf,
    run: &Run,
    began: &mpsc::Sender<()>,
    on: &mpsc::Receiver<()>,
) -> Vec<Step> {
    let mut taken = Vec::new();
    let end = walk(PLAN.to_vec(), &|| halted(fleet, run), &mut |step| {
        if step == PLAN[0] {
            let _ = began.send(());
            let _ = on.recv();
        }
        let root = shelf.root(&run.id);
        fs::create_dir_all(&root)?;
        fs::write(root.join(step.mark()), b"a system")?;
        shelf.mark(&run.id, step, crate::plan::Taken::Whole)?;
        taken.push(step);
        Ok(())
    });
    fleet.end(shelf, run, end);
    taken
}

#[test]
fn a_server_removed_while_it_is_set_up_leaves_nothing_on_the_phone() -> io::Result<()> {
    // The step ends while Remove waits for it, or only after Remove gave up waiting.
    for (what, limit) in [("waited", SOON), ("late", Duration::from_millis(20))] {
        let (_scratch, shelf, id) = shelf(&format!("removed-{what}"))?;
        let fleet = Fleet::default();
        let run = begun(&fleet, &shelf, &id)?;
        let (began, begins) = mpsc::channel();
        let (go, on) = mpsc::channel();
        let taken = thread::scope(|scope| {
            let setup = scope.spawn({
                let (fleet, shelf, run) = (&fleet, &shelf, &run);
                move || installing(fleet, shelf, run, &began, &on)
            });
            let _ = begins.recv();
            fleet.removing(&id);
            scope.spawn(move || {
                thread::sleep(Duration::from_millis(100));
                let _ = go.send(());
            });
            let cleared = fleet.clear(&shelf, &id, limit);
            cleared.map(|_| setup.join().unwrap_or_default())
        })?;
        assert!(!shelf.dir(&id).exists(), "{what}: its folder stays");
        assert_eq!(taken, [Step::System], "{what}: the setup went on");
        let again = fleet.begin(&shelf, &id, &PLAN);
        assert_eq!(again, None, "{what}: a removed server is set up");
    }
    Ok(())
}

#[test]
fn a_server_removed_ends_the_program_of_its_step_and_any_started_after() -> io::Result<()> {
    let (_scratch, shelf, id) = shelf("removed-program")?;
    let fleet = Fleet::default();
    let run = begun(&fleet, &shelf, &id)?;
    let started = |pid| fleet.change(&id, |live| live.program(&run, pid));
    assert_eq!(started(Some(7)), Some((true, false)));
    assert_eq!(fleet.removing(&id), [7]);
    assert_eq!(started(Some(8)).map(|(go, _)| go), Some(false));
    Ok(())
}

#[test]
fn removing_a_running_server_waits_for_its_serve() -> io::Result<()> {
    let (_scratch, shelf, id) = shelf("removed-serve")?;
    let fleet = Fleet::default();
    let run = begun(&fleet, &shelf, &id)?;
    fleet.change(&id, |live| {
        live.starting(&run) && live.serving(&run, 9) && live.listening(&run)
    });
    fleet.end(&shelf, &run, End::Done);
    assert_eq!(phase(&fleet, &id), Some(Phase::Running));
    assert_eq!(fleet.removing(&id), [9]);
    thread::scope(|scope| {
        scope.spawn(|| {
            // What localixd writes as it ends, a moment after it was asked to.
            thread::sleep(Duration::from_millis(50));
            drop(fs::create_dir_all(shelf.root(&id).join("root")));
            fleet.change(&id, |live| live.ended(9, &bye("bye")));
        });
        fleet.clear(&shelf, &id, SOON)
    })?;
    assert!(!shelf.dir(&id).exists());
    assert_eq!(phase(&fleet, &id), None, "nothing of it is kept");
    Ok(())
}

#[test]
fn a_setup_stopped_ends_after_its_step_and_the_next_start_goes_on() -> io::Result<()> {
    let (_scratch, shelf, id) = shelf("stopped")?;
    let fleet = Fleet::default();
    let run = begun(&fleet, &shelf, &id)?;
    let (began, begins) = mpsc::channel();
    let (go, on) = mpsc::channel();
    let (taken, stopped, second) = thread::scope(|scope| {
        let setup = scope.spawn({
            let (fleet, shelf, run) = (&fleet, &shelf, &run);
            move || installing(fleet, shelf, run, &began, &on)
        });
        let _ = begins.recv();
        let stopped = (stop(&fleet, &id), phase(&fleet, &id));
        let second = fleet.begin(&shelf, &id, &PLAN);
        let _ = go.send(());
        (setup.join().unwrap_or_default(), stopped, second)
    });
    assert_eq!(stopped, (None, Some(Phase::Stopping)));
    assert_eq!(second, None, "one run at a time");
    assert_eq!(taken, [Step::System], "the setup went on");
    assert_eq!(phase(&fleet, &id), Some(Phase::Stopped));
    assert!(shelf.is_done(&id, Step::System), "what was taken stays");
    assert!(fleet.begin(&shelf, &id, &PLAN).is_some());
    Ok(())
}

/// localixd ends by itself once its own program was replaced, with nobody asking it to stop.
#[test]
fn a_serve_that_retires_is_started_again() -> io::Result<()> {
    let (_scratch, shelf, id) = shelf("retired")?;
    let fleet = Fleet::default();
    let run = begun(&fleet, &shelf, &id)?;
    fleet.change(&id, |live| {
        live.starting(&run) && live.serving(&run, 9) && live.listening(&run)
    });
    fleet.end(&shelf, &run, End::Done);
    let retired = Bye {
        clean: true,
        last: "retired".to_owned(),
    };
    let then = fleet.change(&id, |live| live.ended(9, &retired));
    assert_eq!(then.and_then(|(then, _)| then), Some(After::Start));
    assert_eq!(phase(&fleet, &id), Some(Phase::Stopped), "no failure");
    assert!(fleet.service().is_some(), "the service stays for it");
    let shown = fleet.lock().get(&id).map(Live::shown);
    assert_eq!(shown, Some(Phase::Starting), "the window on it stays");
    Ok(())
}

/// A start stopped before its localixd runs and after, whose end the run or its watcher hears
/// first: the end of localixd is no failure of the start.
#[test]
fn a_start_stopped_ends_as_stopped() -> io::Result<()> {
    for early in [true, false] {
        for serve_first in [true, false] {
            let (_scratch, shelf, id) = shelf("start-stopped")?;
            let fleet = Fleet::default();
            let run = begun(&fleet, &shelf, &id)?;
            fleet.change(&id, |live| live.starting(&run));
            if early {
                assert_eq!(stop(&fleet, &id), None, "no serve yet");
            }
            let go = fleet.change(&id, |live| live.serving(&run, 9));
            assert_eq!(go.map(|(go, _)| go), Some(!early));
            if !early {
                assert_eq!(stop(&fleet, &id), Some(9));
            }
            let ended = || fleet.change(&id, |live| live.ended(9, &bye("signal")));
            let end = || {
                fleet.change(&id, |live| live.gave_up(9));
                let end = walk(vec![Step::Start], &|| false, &mut |_| {
                    Err(io::Error::other("signal"))
                });
                fleet.end(&shelf, &run, end)
            };
            if serve_first {
                ended();
                assert!(halted(&fleet, &run), "the start reads it as a failure");
                end();
            } else {
                end();
                ended();
            }
            assert_eq!(phase(&fleet, &id), Some(Phase::Stopped));
            assert_eq!(fleet.lock().get(&id).and_then(|l| l.why.clone()), None);
        }
    }
    Ok(())
}

#[test]
fn what_follows_a_start_cut_short_waits_for_its_run() -> io::Result<()> {
    for watcher_first in [true, false] {
        let (_scratch, shelf, id) = shelf("start-again")?;
        let fleet = Fleet::default();
        let run = begun(&fleet, &shelf, &id)?;
        fleet.change(&id, |live| live.starting(&run) && live.serving(&run, 9));
        // A key given while it starts: it starts again with it.
        fleet.change(&id, |live| live.stop_then(After::Start));
        let ended = || fleet.change(&id, |live| live.ended(9, &bye("signal")));
        if watcher_first {
            let then = ended().and_then(|(then, _)| then);
            assert_eq!(then, None, "its run is at it");
        }
        fleet.change(&id, |live| live.gave_up(9));
        let then = fleet.end(&shelf, &run, End::Halted);
        assert_eq!(then.and_then(|(then, _)| then), Some(After::Start));
        assert_eq!(ended().and_then(|(then, _)| then), None, "once");
        assert_eq!(phase(&fleet, &id), Some(Phase::Stopped));
    }
    Ok(())
}

/// Start and Repair asked while the server stops, its run still at a step.
#[test]
fn what_a_person_asks_of_a_stopping_server_is_done_once_it_has_stopped() -> io::Result<()> {
    use After::{Repair, Start};
    for (asked, follows) in [
        (vec![Start], Start),
        (vec![Repair], Repair),
        // Each ends in a start, so a start asked after takes nothing away.
        (vec![Repair, Start], Repair),
        (vec![Start, Repair], Repair),
    ] {
        let (_scratch, shelf, id) = shelf("asked")?;
        let fleet = Fleet::default();
        let ask = |then| fleet.change(&id, |live| live.once_stopped(then));
        let run = begun(&fleet, &shelf, &id)?;
        let now = ask(Start).map(|(waits, _)| waits.is_ok_and(|waits| waits));
        assert_eq!(now, Some(false), "it is not stopping");
        stop(&fleet, &id);
        for then in asked {
            let waits = ask(then).map(|(waits, _)| waits.is_ok_and(|waits| waits));
            assert_eq!(waits, Some(true), "{then:?} is lost");
        }
        assert!(halted(&fleet, &run), "its run ends all the same");
        let then = fleet.end(&shelf, &run, End::Halted);
        assert_eq!(then.and_then(|(then, _)| then), Some(follows));
    }
    Ok(())
}

#[test]
fn a_stop_drops_what_was_asked_and_a_removed_server_refuses_it() -> io::Result<()> {
    let (_scratch, shelf, id) = shelf("asked-dropped")?;
    let fleet = Fleet::default();
    let ask = || fleet.change(&id, |live| live.once_stopped(After::Start));
    let run = begun(&fleet, &shelf, &id)?;
    stop(&fleet, &id);
    ask();
    stop(&fleet, &id);
    let then = fleet.end(&shelf, &run, End::Halted);
    assert_eq!(then.map(|(then, _)| then), Some(None), "it starts again");
    begun(&fleet, &shelf, &id)?;
    fleet.removing(&id);
    let why = ask().and_then(|(waits, _)| waits.err().map(|error| error.to_string()));
    assert_eq!(why.as_deref(), Some("the server is being removed"));
    Ok(())
}

#[test]
fn a_serve_that_ends_by_itself_failed_and_a_step_says_why() -> io::Result<()> {
    let (_scratch, shelf, id) = shelf("failed")?;
    let fleet = Fleet::default();
    let run = begun(&fleet, &shelf, &id)?;
    fleet.change(&id, |live| {
        live.starting(&run) && live.serving(&run, 9) && live.listening(&run)
    });
    fleet.end(&shelf, &run, End::Done);
    fleet.change(&id, |live| live.ended(9, &bye("out of memory")));
    let why = |fleet: &Fleet| fleet.lock().get(&id).and_then(|live| live.why.clone());
    assert_eq!(phase(&fleet, &id), Some(Phase::Failed));
    assert_eq!(
        why(&fleet).as_deref(),
        Some("localixd ended: out of memory")
    );
    let run = begun(&fleet, &shelf, &id)?;
    let end = walk(PLAN.to_vec(), &|| halted(&fleet, &run), &mut |_| {
        Err(io::ErrorKind::StorageFull.into())
    });
    fleet.end(&shelf, &run, end);
    assert_eq!(phase(&fleet, &id), Some(Phase::Failed));
    let said = "There is no room left on this phone.";
    assert_eq!(why(&fleet).as_deref(), Some(said));
    Ok(())
}
