//! Takes a server's steps in order on a thread of its own: a step marked done at its pin is passed
//! over, so a second run resumes where the first stopped; each step's progress is told as it moves
//! (in thousandths, so the page hears only visible change); the first failure stops the run with
//! why. The steps of the prepared system and its copy are [`system`]'s, taken with it held; the
//! steps that bring what a server holds up to date are [`refresh`]'s and are never marked. The
//! agents are checked with localixd before a start ([`agents`]), again whenever a step before it
//! was taken; the last step starts `localixd serve` and waits for it to listen; a new localixd on
//! trial is kept when it does, and the old one put back and started when it does not ([`trial`]).
//! A run whose server is stopped or removed meanwhile ends there ([`live`](super::live)).

use std::io;
use std::sync::Arc;
use std::time::Duration;

use super::agents;
use super::files::{env, layout, write_guest_files};
use super::inside::Inside;
use super::live::{Hold, Run, walk};
use super::manager::Manager;
use super::plan::Step;
use super::progress::{StepState, per_mille};
use super::proot::{self, Layout};
use super::ready::{checked, passed_over};
use super::refresh;
use super::serve::{self, Ran, Said};
use super::system;
use super::trial::{self, Settled};
use super::{access, guest};

/// How long a starting serve may take to listen.
const START_LIMIT: Duration = Duration::from_secs(120);

/// How long a new localixd on trial may take to listen before the old one is put back.
const TRIAL_LIMIT: Duration = Duration::from_secs(45);

/// What a step of a run is given: tells its progress, only when it moves by a thousandth or its
/// words change, says when the step is to end, and runs its programs so a removal ends them.
pub(super) struct Teller<'a> {
    manager: &'a Manager,
    run: &'a Run,
    step: Step,
    last: (u32, String),
}

impl<'a> Teller<'a> {
    /// Tells `done` of the whole (when known) and what the step does now.
    pub(super) fn tell(&mut self, done: Option<(u64, u64)>, detail: &str) {
        let mille = done.map_or(0, |(have, of)| per_mille(have, of));
        if self.last.0 == mille && self.last.1 == detail {
            return;
        }
        self.last = (mille, detail.to_owned());
        self.set(StepState::Running {
            done: done.map(|_| f64::from(mille) / 1000.0),
            detail: (!detail.is_empty()).then(|| detail.to_owned()),
        });
    }

    fn set(&self, state: StepState) {
        self.manager
            .update(&self.run.id, |live| live.step(self.run, self.step, state));
    }

    /// The prepared system for this run alone; the step says so while another server's has it.
    /// [`stopped`] when its own server was stopped or removed first.
    fn hold(&mut self) -> io::Result<Hold<'a>> {
        let (manager, run) = (self.manager, self.run);
        let waits = || self.tell(None, "Waiting for another server's setup");
        manager.fleet.hold(run, waits).ok_or_else(stopped)
    }

    /// An error when the step is to end where it is ([`Live::cut`](super::live::Live::cut)).
    pub(super) fn go(&self) -> io::Result<()> {
        let live = self.manager.lock();
        match live.get(&self.run.id) {
            Some(live) if !live.cut(self.run, self.step) => Ok(()),
            _ => Err(stopped()),
        }
    }

    /// Runs `command` to its end, giving `line` each line it writes; [`stopped`] when the server
    /// was removed meanwhile, since how the program ended then says nothing of it.
    pub(super) fn run(
        &mut self,
        command: &proot::Command,
        mut line: impl FnMut(&mut Self, &str),
    ) -> io::Result<Ran> {
        let (manager, run) = (self.manager, self.run);
        let runs = |pid| manager.fleet.change(&run.id, |live| live.program(run, pid));
        let mut begun = |pid| {
            if !runs(Some(pid)).is_some_and(|(go, _)| go) {
                serve::stop(pid);
            }
        };
        let ran = serve::run(command, &mut begun, &mut |said| line(self, said));
        match runs(None) {
            Some((true, _)) => ran,
            _ => Err(stopped()),
        }
    }
}

/// What a step that was asked to end says ([`io::ErrorKind::Interrupted`]); the run it is of
/// reads it as no failure.
fn stopped() -> io::Error {
    io::Error::new(io::ErrorKind::Interrupted, "the server was stopped")
}

fn halted(manager: &Manager, run: &Run) -> bool {
    let live = manager.lock();
    live.get(&run.id).is_none_or(|live| live.halted(run))
}

/// Runs `plan` for server `id`, on a thread of its own, unless the server was removed or a run is
/// at its steps already. `repair` checks the prepared system by running its programs before
/// trusting it, and prepares it again when they fail.
pub fn spawn(manager: Arc<Manager>, id: String, plan: Vec<Step>, repair: bool) {
    let plan = checked(plan);
    let Some(run) = manager.fleet.begin(&manager.shelf, &id, &plan) else {
        return;
    };
    manager.tell(&id);
    manager.keep_alive();
    std::thread::spawn(move || {
        let mut held: Option<Hold<'_>> = None;
        // Whether a step of this run was taken, so the agents are checked again before the start.
        let mut changed = false;
        let end = walk(plan, &|| halted(&manager, &run), &mut |step| {
            let mut teller = Teller {
                manager: &manager,
                run: &run,
                step,
                last: (u32::MAX, String::new()),
            };
            let makes_system = step.shared() || step == Step::Copy;
            if !makes_system {
                held = None;
            } else if held.is_none() {
                held = Some(teller.hold()?);
                if repair {
                    system::verify(&manager, &mut teller)?;
                }
                teller.go()?;
            }
            let done = system::is_done(&manager, &id, step);
            if !passed_over(step, done, changed) {
                changed |= step != Step::Start;
                teller.tell(None, "");
                take(&manager, &id, step, &mut teller)?;
                if !step.updates() {
                    drop(system::mark(&manager, &id, step));
                }
            }
            teller.set(StepState::Done);
            Ok(())
        });
        drop(held);
        let changed = manager.fleet.end(&manager.shelf, &run, end);
        manager.tell(&id);
        super::lifecycle::follow(&manager, &id, changed);
    });
}

fn take(manager: &Manager, id: &str, step: Step, teller: &mut Teller<'_>) -> io::Result<()> {
    match step {
        Step::Ubuntu | Step::Tools | Step::Node | Step::Localixd | Step::Copy => {
            system::take(manager, id, step, teller)
        }
        Step::Setup => setup(manager, id, teller),
        Step::Agent(agent) => agents::install(manager, id, agent, teller),
        Step::Check => agents::check(manager, id, teller),
        Step::Start => start(manager, id, teller),
        Step::UpdateSystem | Step::UpdateNode | Step::UpdateLocalixd | Step::UpdateAgent(_) => {
            refresh::take(manager, id, step, teller)
        }
    }
}

/// Runs a shell line in a system laid out as `layout`, telling its lines; a failure says its last
/// line.
pub(super) fn shell_in(
    layout: &Layout,
    env: &[(String, String)],
    line: &str,
    teller: &mut Teller<'_>,
) -> io::Result<()> {
    let command = proot::command(layout, env, &proot::shell(line));
    let ran = teller.run(&command, |teller, said| {
        let short: String = said.chars().take(90).collect();
        if !short.trim().is_empty() {
            teller.tell(None, &short);
        }
    })?;
    if ran.status.success() {
        Ok(())
    } else {
        Err(io::Error::other(ran.last()))
    }
}

/// Runs a shell line in the server.
pub(super) fn shell(
    manager: &Manager,
    id: &str,
    line: &str,
    teller: &mut Teller<'_>,
) -> io::Result<()> {
    shell_in(&layout(manager, id)?, &env(manager, id), line, teller)
}

/// Runs a shell line in the server and tells none of its lines: how it ended and what it said.
pub(super) fn untold(
    manager: &Manager,
    id: &str,
    line: &str,
    teller: &mut Teller<'_>,
) -> io::Result<Ran> {
    let (layout, env) = (layout(manager, id)?, env(manager, id));
    let command = proot::command(&layout, &env, &proot::shell(line));
    teller.run(&command, |_, _| {})
}

/// Writes the files the phone needs into the system, then makes this app's device token.
fn setup(manager: &Manager, id: &str, teller: &mut Teller<'_>) -> io::Result<()> {
    write_guest_files(manager, id)?;
    let system = Inside::open(&manager.shelf.root(id))?;
    system.make_folders(guest::DAEMON_HOME)?;
    let harnesses = format!("{}/harnesses.toml", guest::DAEMON_HOME);
    // One that is there in any form is the person's.
    let missing = |error: io::Error| error.kind() == io::ErrorKind::NotFound;
    if system.file(&harnesses).is_err_and(missing) {
        system.replace(&harnesses, guest::HARNESSES.as_bytes())?;
    }
    if manager.shelf.secret(id, "token").is_some() {
        return Ok(());
    }
    teller.tell(None, "Making this app's access");
    // Untold: what localixd says here holds the token.
    let said = quiet(manager, id, access::ADD_DEVICE, teller)?.join("\n");
    let token = access::token_of(&said)
        .ok_or_else(|| io::Error::other("localixd gave no token for this app"))?;
    let shell = access::device_of(&said)
        .as_deref()
        .and_then(access::allow_shell)
        .ok_or_else(|| io::Error::other("localixd named no device for this app"))?;
    quiet(manager, id, &shell, teller)?;
    manager.shelf.put_secret(id, "token", token.as_bytes())
}

/// Runs a shell line in the server and tells none of what it says; a failure is told by its exit
/// alone, since its last line may hold what the line was quiet for.
fn quiet(
    manager: &Manager,
    id: &str,
    line: &str,
    teller: &mut Teller<'_>,
) -> io::Result<Vec<String>> {
    let ran = untold(manager, id, line, teller)?;
    if ran.status.success() {
        Ok(ran.said)
    } else {
        Err(io::Error::other(format!(
            "`{}` ended with {}",
            command_name(line),
            ran.status
        )))
    }
}

/// A command line's program and its first two words, to name it in an error.
fn command_name(line: &str) -> String {
    line.split(' ').take(3).collect::<Vec<_>>().join(" ")
}

/// Starts `localixd serve`; a new localixd on trial is kept when it listens in time, else the old
/// one is put back, recorded with why, and started.
fn start(manager: &Manager, id: &str, teller: &mut Teller<'_>) -> io::Result<()> {
    let dir = manager.shelf.dir(id);
    let Some(tried) = trial::read(&dir) else {
        return start_once(manager, id, teller, START_LIMIT);
    };
    let went = start_once(manager, id, teller, TRIAL_LIMIT);
    let root = manager.shelf.root(id);
    match trial::settle(&root, &dir, &tried, &went, halted(manager, teller.run))? {
        Settled::Kept => {
            // A prepared system's localixd is not the step's: a failure there leaves it for later.
            drop(crate::update::servers::carried_after(manager, &tried.to));
            Ok(())
        }
        Settled::Waits => went,
        Settled::Back => {
            let back = tried.from.as_deref().unwrap_or("the one before");
            teller.tell(None, &format!("Starting localixd {back} again"));
            start_once(manager, id, teller, START_LIMIT)
        }
    }
}

/// Starts `localixd serve` on the server's port and waits up to `limit` until it listens.
fn start_once(
    manager: &Manager,
    id: &str,
    teller: &mut Teller<'_>,
    limit: Duration,
) -> io::Result<()> {
    let run = teller.run;
    let go = |moved: Option<bool>| match moved {
        Some(true) => Ok(()),
        _ => Err(stopped()),
    };
    if manager
        .lock()
        .get(id)
        .is_some_and(|live| live.pid.is_some())
    {
        return go(manager.update(id, |live| live.listening(run)));
    }
    write_guest_files(manager, id)?;
    let mut record = manager.shelf.known(id)?;
    let port = super::lifecycle::free_port(record.port)?;
    record.port = Some(port);
    manager.shelf.write(&record)?;
    go(manager.update(id, |live| live.starting(run)))?;
    teller.tell(None, "Starting localixd");
    let mut env = env(manager, id);
    env.push(("LOCALIXD_LOG".to_owned(), "info".to_owned()));
    let system = Inside::open(&manager.shelf.root(id))?;
    system.make_folders(guest::DAEMON_HOME)?;
    let settings = format!("{}/daemon.toml", guest::DAEMON_HOME);
    system.replace(&settings, guest::daemon_toml(port).as_bytes())?;
    let command = proot::command(&layout(manager, id)?, &env, &guest::SERVE);
    let log = manager.shelf.dir(id).join("serve.log");
    let app = manager.app.clone();
    let owner = id.to_owned();
    let (pid, said) = serve::serve(&command, &log, move |pid, last| {
        super::lifecycle::ended(&app, &owner, pid, &last)
    })?;
    if go(manager.update(id, |live| live.serving(run, pid))).is_err() {
        serve::stop(pid);
    }
    let failed = match said.recv_timeout(limit) {
        Ok(Said::Listening) => return go(manager.update(id, |live| live.listening(run))),
        Ok(Said::Ended(last)) => io::Error::other(last),
        Err(_) => {
            serve::stop(pid);
            io::Error::other(format!(
                "localixd did not listen in {} seconds",
                limit.as_secs()
            ))
        }
    };
    manager.update(id, |live| live.gave_up(pid));
    Err(failed)
}
