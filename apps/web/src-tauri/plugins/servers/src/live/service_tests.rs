//! Tests of what the foreground service says: a server walked through every order of what a person
//! asks and what of it ends, and the words for several.

use std::io;

use super::super::tests::{begun, bye, shelf, stop};
use super::super::{After, End, Run, Step};
use super::*;
use crate::servers::Shelf;

/// What may happen to a server.
#[derive(Debug, Clone, Copy)]
enum Event {
    /// Its run starts `localixd serve`.
    Serves,
    /// That listens.
    Listens,
    /// Its run's thread ends.
    RunEnds,
    /// The thread of a run before it ends.
    OldRunEnds,
    /// `localixd serve` ends.
    ServeEnds,
    /// A person stops it.
    Stop,
    /// A person starts it.
    Start,
    /// A person gives it a key, so it starts again.
    Key,
    /// A person removes it.
    Remove,
}

const EVENTS: [Event; 9] = [
    Event::Serves,
    Event::Listens,
    Event::RunEnds,
    Event::OldRunEnds,
    Event::ServeEnds,
    Event::Stop,
    Event::Start,
    Event::Key,
    Event::Remove,
];

/// How many events a walk is long.
const DEEP: usize = 6;

/// One server with what of it runs in truth, moved as the runner and the callers do, and what the
/// service was last told.
struct Walk<'a> {
    fleet: Fleet,
    shelf: &'a Shelf,
    id: &'a str,
    run: Option<Run>,
    old: Vec<Run>,
    serve: Option<u32>,
    listens: bool,
    pids: u32,
    told: Option<Words>,
}

impl<'a> Walk<'a> {
    fn new(shelf: &'a Shelf, id: &'a str) -> Self {
        let mut walk = Self {
            fleet: Fleet::default(),
            shelf,
            id,
            run: None,
            old: Vec::new(),
            serve: None,
            listens: false,
            pids: 8,
            told: None,
        };
        walk.begin();
        walk
    }

    fn begin(&mut self) {
        if let Some(run) = self.fleet.begin(self.shelf, self.id, &[Step::Start]) {
            self.old.extend(self.run.replace(run));
            self.listens = false;
            self.told = self.fleet.service();
        }
    }

    /// Changes the server; the service is told again when the change says so.
    fn change<T>(&mut self, change: impl FnOnce(&mut Live) -> T) -> Option<T> {
        let (gave, moved) = self.fleet.change(self.id, change)?;
        if moved {
            self.told = self.fleet.service();
        }
        Some(gave)
    }

    /// What follows an end is done, and only then is the service told.
    fn follow(&mut self, changed: Option<(Option<After>, bool)>) {
        let Some((then, mut moved)) = changed else {
            return;
        };
        if then.is_some() {
            assert!(self.fleet.service().is_some(), "it goes and comes back");
            self.begin();
            let followed = self.fleet.change(self.id, Live::followed);
            moved |= followed.is_some_and(|(next, moved)| {
                assert_eq!(next, None, "nothing was asked since");
                moved
            });
        }
        if moved {
            self.told = self.fleet.service();
        }
    }

    fn end(&mut self, run: &Run, end: End) {
        let changed = self.fleet.end(self.shelf, run, end);
        self.follow(changed);
    }

    /// Lets `event` happen; false when it cannot now.
    fn happens(&mut self, event: Event) -> bool {
        match event {
            Event::Serves => {
                let Some(run) = self.run.clone().filter(|_| self.serve.is_none()) else {
                    return false;
                };
                if self.listens || self.change(|live| live.starting(&run)) != Some(true) {
                    return false;
                }
                self.pids += 1;
                let pid = self.pids;
                self.serve = Some(pid);
                self.change(|live| live.serving(&run, pid));
            }
            Event::Listens => {
                let Some(run) = self.run.clone().filter(|_| self.serve.is_some()) else {
                    return false;
                };
                if self.listens || self.change(|live| live.listening(&run)) != Some(true) {
                    return false;
                }
                self.listens = true;
            }
            Event::RunEnds => {
                let Some(run) = self.run.take() else {
                    return false;
                };
                if self.listens {
                    self.end(&run, End::Done);
                } else {
                    if let Some(pid) = self.serve.take() {
                        self.change(|live| live.gave_up(pid));
                    }
                    let failed = End::Failed(Step::Start, io::Error::other("no"));
                    self.end(&run, failed);
                }
            }
            Event::OldRunEnds => {
                let Some(run) = self.old.pop() else {
                    return false;
                };
                self.end(&run, End::Done);
            }
            Event::ServeEnds => {
                let Some(pid) = self.serve.take() else {
                    return false;
                };
                let changed = self
                    .fleet
                    .change(self.id, |live| live.ended(pid, &bye("bye")));
                self.follow(changed);
            }
            Event::Stop => drop(self.change(Live::stop)),
            Event::Start => {
                let asked = self.change(|live| live.once_stopped(After::Start));
                if matches!(asked, Some(Ok(false))) {
                    self.begin();
                }
            }
            Event::Key => drop(self.change(|live| live.stop_then(After::Start))),
            Event::Remove => {
                self.fleet.removing(self.id);
                self.told = self.fleet.service();
            }
        }
        true
    }

    fn check(&self, path: &[Event]) {
        let runs = self.run.is_some() || !self.old.is_empty() || self.serve.is_some();
        let says = self.fleet.service();
        assert_eq!(says.is_some(), runs, "{path:?}: {says:?}");
        assert_eq!(self.told, says, "{path:?}: the service was not told");
    }
}

/// Every walk that goes on from `path`, each from its beginning: how many there were.
fn walks(shelf: &Shelf, id: &str, path: &mut Vec<Event>) -> usize {
    let mut walked = 0;
    for event in EVENTS {
        let mut walk = Walk::new(shelf, id);
        for before in path.iter() {
            walk.happens(*before);
        }
        if !walk.happens(event) {
            continue;
        }
        path.push(event);
        walk.check(path);
        walked += 1;
        if path.len() < DEEP {
            walked += walks(shelf, id, path);
        }
        path.pop();
    }
    walked
}

#[test]
fn the_service_stays_while_anything_of_a_server_runs_and_goes_once_nothing_does() -> io::Result<()>
{
    let (_scratch, shelf, id) = shelf("service-walks")?;
    let walked = walks(&shelf, &id, &mut Vec::new());
    assert!(walked > 10_000, "{walked} walks");
    Ok(())
}

#[test]
fn a_server_that_ends_its_work_is_said_to_stop_and_one_asked_for_again_to_restart() -> io::Result<()>
{
    let (_scratch, shelf, id) = shelf("service-words")?;
    let fleet = Fleet::default();
    let says = || fleet.service().map(|words| words.text).unwrap_or_default();
    assert_eq!(says(), "");
    let run = begun(&fleet, &shelf, &id)?;
    assert_eq!(says(), "Setting up a Localix server");
    stop(&fleet, &id);
    assert_eq!(says(), "Stopping a Localix server");
    fleet.change(&id, |live| live.once_stopped(After::Start));
    assert_eq!(says(), "Restarting a Localix server");
    fleet.removing(&id);
    assert_eq!(says(), "Stopping a Localix server", "its run ends still");
    fleet.end(&shelf, &run, End::Halted);
    assert_eq!(says(), "");
    Ok(())
}

/// A notice whose Stop does nothing more offers none, and agents that end do not keep working.
#[test]
fn a_notice_of_servers_that_only_end_offers_no_stop() -> io::Result<()> {
    let (_scratch, shelf, id) = shelf("service-notice")?;
    let fleet = Fleet::default();
    let offers = || {
        let words = fleet.service();
        words.map(|words| (words.stop, !words.detail.is_empty()))
    };
    begun(&fleet, &shelf, &id)?;
    assert_eq!(offers(), Some((true, true)), "it is set up");
    stop(&fleet, &id);
    assert_eq!(offers(), Some((false, false)), "it ends");
    fleet.change(&id, |live| live.once_stopped(After::Start));
    assert_eq!(
        offers(),
        Some((true, true)),
        "a Stop would keep it from starting"
    );
    stop(&fleet, &id);
    assert_eq!(offers(), Some((false, false)));
    let other = shelf.create("y", 6)?.id;
    begun(&fleet, &shelf, &other)?;
    assert_eq!(offers(), Some((true, true)), "another is set up");
    Ok(())
}

#[test]
fn of_several_servers_the_service_says_what_is_made_then_what_runs() -> io::Result<()> {
    let (_scratch, shelf, first) = shelf("service-several")?;
    let fleet = Fleet::default();
    let says = || fleet.service().map(|words| words.text).unwrap_or_default();
    let mut ids = vec![first];
    for seed in [6, 7] {
        ids.push(shelf.create("y", seed)?.id);
    }
    let listens = |id: &str| -> io::Result<()> {
        let run = begun(&fleet, &shelf, id)?;
        fleet.change(id, |live| {
            live.starting(&run) && live.serving(&run, 9) && live.listening(&run)
        });
        fleet.end(&shelf, &run, End::Done);
        Ok(())
    };
    listens(&ids[0])?;
    assert_eq!(says(), "Localix server running");
    let setup = begun(&fleet, &shelf, &ids[1])?;
    assert_eq!(says(), "Setting up a Localix server");
    listens(&ids[2])?;
    stop(&fleet, &ids[1]);
    assert_eq!(says(), "2 Localix servers running", "one ends its work");
    stop(&fleet, &ids[0]);
    stop(&fleet, &ids[2]);
    assert_eq!(says(), "Stopping a Localix server");
    fleet.end(&shelf, &setup, End::Halted);
    assert_eq!(says(), "Stopping a Localix server", "two serves end still");
    for id in [&ids[0], &ids[2]] {
        fleet.change(id, |live| live.ended(9, &bye("bye")));
    }
    assert_eq!(says(), "");
    Ok(())
}
