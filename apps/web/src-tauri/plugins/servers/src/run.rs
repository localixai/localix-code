//! Takes a server's steps in order on a thread of its own: a step marked done is passed over, so a
//! second run resumes where the first stopped; each step's progress is told as it moves (in
//! thousandths, so the page hears only visible change); the first failure stops the run with why.
//! What a server is made of is put in by [`carried`] and [`cli`]; the last
//! step starts `localixd serve` and waits for it to listen. A run whose server is stopped or removed
//! meanwhile ends there ([`live`](super::live)).

use std::io;
use std::sync::Arc;
use std::time::Duration;

use localix_code_update::fetch::per_mille;

use super::files::{layout, write_guest_files};
use super::inside::Inside;
use super::live::{Run, walk};
use super::manager::Manager;
use super::plan::{Step, Taken};
use super::progress::StepState;
use super::proot;
use super::serve::{self, Ran, Said, Word};
use super::{access, carried, cli, guest};

/// How long a starting serve may take to listen.
const START_LIMIT: Duration = Duration::from_secs(120);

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

    /// An error when the run was asked to end: the step stops where it is, to be taken again whole.
    pub(super) fn go(&self) -> io::Result<()> {
        if halted(self.manager, self.run) {
            Err(stopped())
        } else {
            Ok(())
        }
    }

    /// Runs `command` to its end, giving `heard` each word of it; [`stopped`] when the server
    /// was removed meanwhile, since how the program ended then says nothing of it.
    pub(super) fn run(
        &mut self,
        command: &proot::Command,
        mut heard: impl FnMut(&mut Self, Word<'_>),
    ) -> io::Result<Ran> {
        let (manager, run) = (self.manager, self.run);
        let runs = |pid| manager.fleet.change(&run.id, |live| live.program(run, pid));
        let mut begun = |pid| {
            if !runs(Some(pid)).is_some_and(|(go, _)| go) {
                serve::stop(pid);
            }
        };
        let ran = serve::run(command, &mut begun, &mut |word| heard(self, word));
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
/// at its steps already.
pub fn spawn(manager: Arc<Manager>, id: String, plan: &'static [Step]) {
    let Some(run) = manager.fleet.begin(&manager.shelf, &id, plan) else {
        return;
    };
    manager.tell(&id);
    manager.keep_alive();
    std::thread::spawn(move || {
        let end = walk(plan.to_vec(), &|| halted(&manager, &run), &mut |step| {
            let mut teller = Teller {
                manager: &manager,
                run: &run,
                step,
                last: (u32::MAX, String::new()),
            };
            if !manager.shelf.is_done(&id, step) {
                teller.tell(None, "");
                let taken = take(&manager, &id, step, &mut teller)?;
                drop(manager.shelf.mark(&id, step, taken));
            }
            teller.set(StepState::Done);
            Ok(())
        });
        let changed = manager.fleet.end(&manager.shelf, &run, end);
        if manager.shelf.read(&id).is_none() {
            // Removed while a download was still at it.
            carried::forget(&manager, &id);
        }
        manager.tell(&id);
        super::lifecycle::follow(&manager, &id, changed);
    });
}

fn take(manager: &Manager, id: &str, step: Step, teller: &mut Teller<'_>) -> io::Result<Taken> {
    match step {
        Step::System => carried::system(manager, id, teller)?,
        Step::Localixd => return carried::localixd(manager, id, teller),
        Step::Setup => setup(manager, id, teller)?,
        Step::Cli => cli::put(manager, id, teller)?,
        Step::Start => start(manager, id, teller)?,
    }
    Ok(Taken::Whole)
}

/// Runs a shell line in the server, giving `heard` each word of it; a failure says its last line.
pub(super) fn shell(
    manager: &Manager,
    id: &str,
    line: &str,
    teller: &mut Teller<'_>,
    heard: impl FnMut(&mut Teller<'_>, Word<'_>),
) -> io::Result<()> {
    let command = proot::command(
        &layout(manager, id)?,
        &proot::guest_env(),
        &proot::shell(line),
    );
    let ran = teller.run(&command, heard)?;
    if ran.status.success() {
        Ok(())
    } else {
        Err(io::Error::other(ran.last()))
    }
}

/// Runs a shell line in the server and tells none of its lines: how it ended and what it said.
pub(super) fn untold(
    manager: &Manager,
    id: &str,
    line: &str,
    teller: &mut Teller<'_>,
) -> io::Result<Ran> {
    let command = proot::command(
        &layout(manager, id)?,
        &proot::guest_env(),
        &proot::shell(line),
    );
    teller.run(&command, |_, _| {})
}

/// Writes the files the phone needs into the system, then makes this app's device token.
fn setup(manager: &Manager, id: &str, teller: &mut Teller<'_>) -> io::Result<()> {
    write_guest_files(manager, id)?;
    let system = Inside::open(&manager.shelf.root(id))?;
    system.make_folders(guest::DAEMON_HOME)?;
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

/// Starts `localixd serve` on the server's port and waits until it listens.
fn start(manager: &Manager, id: &str, teller: &mut Teller<'_>) -> io::Result<()> {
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
    let mut env = proot::guest_env();
    env.push(("LOCALIXD_LOG".to_owned(), "info".to_owned()));
    let system = Inside::open(&manager.shelf.root(id))?;
    system.make_folders(guest::DAEMON_HOME)?;
    let settings = format!("{}/daemon.toml", guest::DAEMON_HOME);
    system.replace(&settings, guest::daemon_toml(port).as_bytes())?;
    let command = proot::command(&layout(manager, id)?, &env, &guest::SERVE);
    let log = manager.shelf.dir(id).join("serve.log");
    let app = manager.app.clone();
    let owner = id.to_owned();
    let (pid, said) = serve::serve(&command, &log, move |pid, bye| {
        super::lifecycle::ended(&app, &owner, pid, &bye)
    })?;
    if go(manager.update(id, |live| live.serving(run, pid))).is_err() {
        serve::stop(pid);
    }
    let failed = match said.recv_timeout(START_LIMIT) {
        Ok(Said::Listening) => return go(manager.update(id, |live| live.listening(run))),
        Ok(Said::Ended(last)) => io::Error::other(last),
        Err(_) => {
            serve::stop(pid);
            io::Error::other(format!(
                "localixd did not listen in {} seconds",
                START_LIMIT.as_secs()
            ))
        }
    };
    manager.update(id, |live| live.gave_up(pid));
    Err(failed)
}
