//! Takes a server's steps in order on a thread of its own: a step marked done at its pin is passed
//! over, so a second run resumes where the first stopped; each step's progress is told as it moves
//! (in thousandths, so the page hears only visible change); the first failure stops the run with
//! why. The steps of the prepared system and its copy are [`system`]'s, taken under its lock; the
//! steps that bring what a server holds up to date are [`refresh`]'s and are never marked. The
//! agents are checked with localixd before a start ([`agents`]), again whenever a step before it
//! was taken; the last step starts `localixd serve` and waits for it to listen; a new localixd on
//! trial is kept when it does, and the old one put back and started when it does not ([`trial`]).

use std::fs;
use std::io;
use std::path::Path;
use std::sync::{Arc, MutexGuard};
use std::time::Duration;

use super::agents;
use super::files::{env, layout, write_guest_files};
use super::manager::{Manager, Phase};
use super::plan::Step;
use super::progress::{Job, StepState, per_mille};
use super::proot::{self, Layout};
use super::ready::{checked, passed_over};
use super::refresh;
use super::serve::{self, Said};
use super::servers::Record;
use super::system;
use super::trial;
use super::{access, guest};

/// How long a starting serve may take to listen.
const START_LIMIT: Duration = Duration::from_secs(120);

/// How long a new localixd on trial may take to listen before the old one is put back.
const TRIAL_LIMIT: Duration = Duration::from_secs(45);

/// Tells one step's progress, only when it moves by a thousandth or its words change.
pub(super) struct Teller<'a> {
    manager: &'a Manager,
    id: &'a str,
    step: Step,
    last: (u32, String),
}

impl Teller<'_> {
    /// Tells `done` of the whole (when known) and what the step does now.
    pub(super) fn tell(&mut self, done: Option<(u64, u64)>, detail: &str) {
        let mille = done.map_or(0, |(have, of)| per_mille(have, of));
        if self.last.0 == mille && self.last.1 == detail {
            return;
        }
        self.last = (mille, detail.to_owned());
        let state = StepState::Running {
            done: done.map(|_| f64::from(mille) / 1000.0),
            detail: (!detail.is_empty()).then(|| detail.to_owned()),
        };
        let step = self.step;
        self.manager.update(self.id, |live| {
            if let Some(job) = live.job.as_mut() {
                job.set(step, state);
            }
        });
    }
}

/// Runs `plan` for server `id`, on a thread of its own. `repair` checks the prepared system by
/// running its programs before trusting it, and prepares it again when they fail.
pub fn spawn(manager: Arc<Manager>, id: String, plan: Vec<Step>, repair: bool) {
    let plan = checked(plan);
    manager.update(&id, |live| {
        live.phase = Phase::Installing;
        live.why = None;
        live.job = Some(Job::new(&plan));
    });
    std::thread::spawn(move || {
        let mut held: Option<MutexGuard<'static, ()>> = None;
        // Whether a step of this run was taken, so the agents are checked again before the start.
        let mut changed = false;
        for step in plan {
            let mut teller = Teller {
                manager: &manager,
                id: &id,
                step,
                last: (u32::MAX, String::new()),
            };
            let makes_system = step.shared() || step == Step::Copy;
            if !makes_system {
                held = None;
            } else if held.is_none() {
                held = Some(system::hold(&mut teller));
                if repair && let Err(error) = system::verify(&manager, &mut teller) {
                    fail(&manager, &id, step, &error);
                    return;
                }
            }
            let done = system::is_done(&manager, &id, step);
            if passed_over(step, done, changed) {
                set(&manager, &id, step, StepState::Done);
                continue;
            }
            changed |= step != Step::Start;
            teller.tell(None, "");
            match take(&manager, &id, step, &mut teller) {
                Ok(()) => {
                    if !step.updates() {
                        drop(system::mark(&manager, &id, step));
                    }
                    set(&manager, &id, step, StepState::Done);
                }
                Err(error) => {
                    fail(&manager, &id, step, &error);
                    return;
                }
            }
        }
        drop(held);
        manager.update(&id, |live| {
            live.job = None;
            // A plan with no start (updates of a stopped server) leaves it stopped.
            if live.phase == Phase::Installing {
                live.phase = Phase::Stopped;
            }
        });
    });
}

fn fail(manager: &Manager, id: &str, step: Step, error: &io::Error) {
    let why = error.to_string();
    manager.update(id, |live| {
        if let Some(job) = live.job.as_mut() {
            job.set(step, StepState::Failed { why: why.clone() });
        }
        live.phase = Phase::Failed;
        live.why = Some(why);
    });
}

fn set(manager: &Manager, id: &str, step: Step, state: StepState) {
    manager.update(id, |live| {
        if let Some(job) = live.job.as_mut() {
            job.set(step, state);
        }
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
) -> io::Result<Vec<String>> {
    let command = proot::command(layout, env, &proot::shell(line));
    let ran = serve::run(&command, &mut |said| {
        let short: String = said.chars().take(90).collect();
        if !short.trim().is_empty() {
            teller.tell(None, &short);
        }
    })?;
    if ran.status.success() {
        Ok(ran.said)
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
) -> io::Result<Vec<String>> {
    shell_in(&layout(manager, id)?, &env(manager, id), line, teller)
}

/// Writes the files the phone needs into the system, then makes this app's device token.
fn setup(manager: &Manager, id: &str, teller: &mut Teller<'_>) -> io::Result<()> {
    write_guest_files(manager, id)?;
    let harnesses = manager.shelf.root(id).join("root/.localixd/harnesses.toml");
    if !harnesses.exists() {
        fs::create_dir_all(harnesses.parent().unwrap_or(Path::new("/")))?;
        fs::write(&harnesses, guest::HARNESSES)?;
    }
    if manager.shelf.secret(id, "token").is_some() {
        return Ok(());
    }
    teller.tell(None, "Making this app's access");
    // Untold: what localixd says here holds the token.
    let said = quiet(manager, id, access::ADD_DEVICE)?.join("\n");
    let token = access::token_of(&said)
        .ok_or_else(|| io::Error::other("localixd gave no token for this app"))?;
    let shell = access::device_of(&said)
        .as_deref()
        .and_then(access::allow_shell)
        .ok_or_else(|| io::Error::other("localixd named no device for this app"))?;
    quiet(manager, id, &shell)?;
    manager.shelf.put_secret(id, "token", token.as_bytes())
}

/// Runs a shell line in the server and tells none of what it says; a failure is told by its exit
/// alone, since its last line may hold what the line was quiet for.
fn quiet(manager: &Manager, id: &str, line: &str) -> io::Result<Vec<String>> {
    let command = proot::command(
        &layout(manager, id)?,
        &env(manager, id),
        &proot::shell(line),
    );
    let ran = serve::run(&command, &mut |_said| {})?;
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
    match start_once(manager, id, teller, TRIAL_LIMIT) {
        Ok(()) => {
            trial::keep(&dir, &tried)?;
            // A prepared system's localixd is not the step's: a failure there leaves it for later.
            drop(crate::update::servers::carried_after(manager, &tried.to));
            Ok(())
        }
        Err(error) => {
            let why = format!("localixd {} did not start: {error}", tried.to);
            trial::back(&manager.shelf.root(id), &dir, &tried, &why)?;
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
    if manager
        .lock()
        .get(id)
        .is_some_and(|live| live.pid.is_some())
    {
        manager.update(id, |live| live.phase = Phase::Running);
        return Ok(());
    }
    write_guest_files(manager, id)?;
    let mut record: Record = manager
        .shelf
        .read(id)
        .ok_or_else(|| io::Error::other("no such server"))?;
    let port = super::lifecycle::free_port(record.port)?;
    record.port = Some(port);
    manager.shelf.write(&record)?;
    manager.update(id, |live| live.phase = Phase::Starting);
    teller.tell(None, "Starting localixd");
    let mut env = env(manager, id);
    env.push(("LOCALIXD_LOG".to_owned(), "info".to_owned()));
    let home = manager.shelf.root(id).join("root/.localixd");
    fs::create_dir_all(&home)?;
    fs::write(home.join("daemon.toml"), guest::daemon_toml(port))?;
    let command = proot::command(&layout(manager, id)?, &env, &guest::SERVE);
    let log = manager.shelf.dir(id).join("serve.log");
    let app = manager.app.clone();
    let owner = id.to_owned();
    let (pid, said) = serve::serve(&command, &log, move |pid, last| {
        super::lifecycle::ended(&app, &owner, pid, &last)
    })?;
    manager.update(id, |live| live.pid = Some(pid));
    let failed = match said.recv_timeout(limit) {
        Ok(Said::Listening) => {
            manager.update(id, |live| live.phase = Phase::Running);
            return Ok(());
        }
        Ok(Said::Ended(last)) => io::Error::other(last),
        Err(_) => {
            serve::stop(pid);
            io::Error::other(format!(
                "localixd did not listen in {} seconds",
                limit.as_secs()
            ))
        }
    };
    // This serve is over for the step: a later start must not take it for one running.
    manager.update(id, |live| {
        if live.pid == Some(pid) {
            live.pid = None;
        }
    });
    Err(failed)
}
