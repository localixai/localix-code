//! What a person does to a server on this phone: make one, start, stop, repair, rename, remove,
//! add agents, give its agents a key; and what the server does on its own: end. Each answers at
//! once with the server as it is now; a step that takes time runs on its own thread and is told
//! as it moves.

use std::collections::BTreeMap;
use std::io;
use std::net::{Ipv4Addr, TcpListener};
use std::sync::{Arc, mpsc};
use std::time::Duration;

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager as _, Wry};

use super::bridge::BridgeError;
use super::guest::KEYS;
use super::live::{After, Live, Phase};
use super::manager::{Manager, ServerView};
use super::plan::{Agent, System, whole};
use super::run;
use super::serve;
use super::servers::Record;
use super::system;

/// How long a removal waits for what the server runs to end: past the grace a stop gives.
const ENDING: Duration = Duration::from_secs(8);

/// A loopback port to listen on: the one kept when it is free, else one the phone gives.
pub fn free_port(kept: Option<u16>) -> io::Result<u16> {
    if let Some(port) = kept
        && TcpListener::bind((Ipv4Addr::LOCALHOST, port)).is_ok()
    {
        return Ok(port);
    }
    Ok(TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?
        .local_addr()?
        .port())
}

fn busy(manager: &Manager, id: &str) -> bool {
    manager.lock().get(id).is_some_and(|live| {
        matches!(
            live.phase,
            Phase::Installing | Phase::Starting | Phase::Stopping
        )
    })
}

/// Whether `then`, asked by a person, waits for the end of a server that is stopping; an error
/// when the server is being removed.
fn waits(manager: &Manager, id: &str, then: After) -> io::Result<bool> {
    let asked = manager.update(id, |live| live.once_stopped(then));
    Ok(asked.transpose()?.unwrap_or(false))
}

/// Where a server's system stands: its own (of whatever pins; updates bring it up to date), or
/// the prepared one to copy, or none prepared yet.
fn system_of(manager: &Manager, id: &str) -> System {
    if manager.shelf.has_system(id) {
        System::Kept
    } else if system::ready(manager) {
        System::Prepared
    } else {
        System::Unprepared
    }
}

/// A new server with `agents`, its install started.
pub fn create(manager: &Arc<Manager>, name: &str, agents: &[Agent]) -> io::Result<ServerView> {
    let seed = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos() as u64);
    let record = manager.shelf.create(name, agents, seed)?;
    manager.bridge().ask_notifications();
    let plan = whole(agents, system_of(manager, &record.id));
    run::spawn(Arc::clone(manager), record.id.clone(), plan, false);
    Ok(manager.view(&record))
}

/// Starts a server: the updates waiting for its start (when they come in on their own), the steps
/// not yet taken, then `localixd serve`. One that is stopping starts once it has stopped.
pub fn start(manager: &Arc<Manager>, id: &str) -> io::Result<ServerView> {
    let record = manager.shelf.known(id)?;
    if !waits(manager, id, After::Start)? {
        set_off(manager, &record);
    }
    Ok(manager.view(&record))
}

/// Starts the server of `record` now, unless it is at something.
pub fn set_off(manager: &Arc<Manager>, record: &Record) {
    if busy(manager, &record.id) {
        return;
    }
    let agents: Vec<Agent> = record.agents.iter().copied().collect();
    let mut plan = crate::update::servers::at_start(manager, record);
    plan.extend(whole(&agents, system_of(manager, &record.id)));
    run::spawn(Arc::clone(manager), record.id.clone(), plan, false);
}

/// Asks a server to end, be it running, starting or set up; what was to follow its end is dropped
/// (an update that waited for it to be idle comes in at its next start), and a setup goes on from
/// where it stopped at the next start.
pub fn stop(manager: &Manager, id: &str) {
    if let Some(Some(pid)) = manager.update(id, Live::stop) {
        serve::stop(pid);
    }
}

/// Stops every server: the notification's Stop.
pub fn stop_all(manager: &Manager) {
    let ids: Vec<String> = manager.lock().keys().cloned().collect();
    for id in ids {
        stop(manager, &id);
    }
}

/// Takes every step again, then starts: the prepared system checked by running its programs (and
/// prepared again when they fail), copied over the server's (the person's files kept), its setup
/// and agents. One that is stopping is repaired once it has stopped.
pub fn repair(manager: &Arc<Manager>, id: &str) -> io::Result<ServerView> {
    let record = manager.shelf.known(id)?;
    if !waits(manager, id, After::Repair)? {
        take_again(manager, &record)?;
    }
    Ok(manager.view(&record))
}

/// Repairs the server of `record` now, or once its serve has ended, unless it is at something.
fn take_again(manager: &Arc<Manager>, record: &Record) -> io::Result<()> {
    let id = &record.id;
    if busy(manager, id) || after_end(manager, id, After::Repair) {
        return Ok(());
    }
    manager.shelf.unmark(id)?;
    let agents: Vec<Agent> = record.agents.iter().copied().collect();
    let plan = whole(&agents, System::Unprepared);
    run::spawn(Arc::clone(manager), id.clone(), plan, true);
    Ok(())
}

/// Gives a server another name.
pub fn rename(manager: &Manager, id: &str, name: &str) -> io::Result<ServerView> {
    let mut record = manager.shelf.known(id)?;
    let name = name.trim();
    if !name.is_empty() {
        record.name = name.chars().take(60).collect();
        manager.shelf.write(&record)?;
    }
    manager.tell(id);
    Ok(manager.view(&record))
}

/// Puts more agents into a server: their steps are taken, then it starts (or keeps running).
pub fn add_agents(manager: &Arc<Manager>, id: &str, agents: &[Agent]) -> io::Result<ServerView> {
    let mut record = manager.shelf.known(id)?;
    record.agents.extend(agents.iter().copied());
    manager.shelf.write(&record)?;
    start(manager, id)
}

/// Stops a server, whatever it is at, and removes it with all it holds; how many bytes that freed.
pub fn remove(manager: &Manager, id: &str) -> io::Result<u64> {
    if !super::servers::valid_id(id) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            format!("invalid server id: {id}"),
        ));
    }
    for pid in manager.fleet.removing(id) {
        serve::stop(pid);
    }
    manager.tell(id);
    manager.keep_alive();
    let freed = manager.fleet.clear(&manager.shelf, id, ENDING);
    // One that could not be removed is there still.
    manager.tell(id);
    freed
}

/// The bytes a server takes.
pub fn size(manager: &Manager, id: &str) -> u64 {
    if manager.shelf.read(id).is_none() {
        return 0;
    }
    super::servers::size_of(&manager.shelf.dir(id))
}

/// Where the page connects: the port of a running server and this app's token for it.
pub fn endpoint(manager: &Manager, id: &str) -> io::Result<(u16, String)> {
    let record = manager.shelf.known(id)?;
    let running = manager
        .lock()
        .get(id)
        .is_some_and(|l| l.phase == Phase::Running);
    let token = manager.shelf.secret(id, "token");
    match (running, record.port, token) {
        (true, Some(port), Some(token)) => Ok((port, token.trim().to_owned())),
        _ => Err(io::Error::other("the server is not running")),
    }
}

/// The names of the keys given to a server's agents (never their values).
pub fn keys(manager: &Manager, id: &str) -> Vec<String> {
    if manager.shelf.read(id).is_none() {
        return Vec::new();
    }
    read_keys(manager, id).into_keys().collect()
}

fn read_keys(manager: &Manager, id: &str) -> BTreeMap<String, String> {
    let text = manager.shelf.secret(id, "keys.json").unwrap_or_default();
    serde_json::from_str(&text).unwrap_or_default()
}

/// Gives a key to a server's agents, or takes it away with an empty value; a running server starts
/// again so its agents see the change.
pub fn set_key(
    manager: &Arc<Manager>,
    id: &str,
    name: &str,
    value: &str,
) -> io::Result<ServerView> {
    let record = manager.shelf.known(id)?;
    if !KEYS.iter().any(|(known, _)| *known == name) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "not a key the app gives",
        ));
    }
    let mut keys = read_keys(manager, id);
    let value = value.trim();
    if value.is_empty() {
        keys.remove(name);
    } else {
        keys.insert(name.to_owned(), value.to_owned());
    }
    let text = serde_json::to_string(&keys).map_err(io::Error::other)?;
    manager.shelf.put_secret(id, "keys.json", text.as_bytes())?;
    after_end(manager, id, After::Start);
    Ok(manager.view(&record))
}

/// When the server runs, stops it and does `then` once it has ended; false when it does not run.
pub fn after_end(manager: &Manager, id: &str, then: After) -> bool {
    let Some(Some(pid)) = manager.update(id, |live| live.stop_then(then)) else {
        return false;
    };
    serve::stop(pid);
    true
}

/// A serve (process group `pid`) ended: stopped when asked, retired for an update that waited
/// for it, failed when neither (with its last line); what was to follow the end is done.
pub fn ended(app: &AppHandle<Wry>, id: &str, pid: u32, last: &str) {
    let Some(manager) = app.try_state::<Arc<Manager>>() else {
        return;
    };
    let changed = manager.update_quiet(id, |live| live.ended(pid, last));
    follow(&manager, id, changed);
}

/// Does `after` for a server that has stopped. It asks nothing of the stop itself, as a person's
/// Start does: one that came meanwhile holds.
fn carry_out(manager: &Arc<Manager>, id: &str, after: After) -> io::Result<()> {
    let record = manager.shelf.known(id)?;
    match after {
        After::Start => set_off(manager, &record),
        After::Repair => take_again(manager, &record)?,
        After::Update { choice, manual } => {
            crate::update::servers::after_end(manager, &record, choice, manual);
        }
    }
    Ok(())
}

/// Does what follows a server's end (`changed` as the live state gave it), then the service
/// follows where the server is.
pub fn follow(manager: &Arc<Manager>, id: &str, changed: Option<(Option<After>, bool)>) {
    let Some((mut then, mut moved)) = changed else {
        return;
    };
    while let Some(after) = then.take() {
        drop(carry_out(manager, id, after));
        // A Stop meanwhile, and what was asked after it.
        if let Some((next, more)) = manager.update_quiet(id, Live::followed) {
            then = next;
            moved |= more;
        }
    }
    if moved {
        manager.keep_alive();
    }
}

/// Stops every server each time the person presses Stop in the notification. A press is heard on
/// Android's main thread, which stopping waits for, so it is done on a thread of its own; one that
/// comes meanwhile takes its turn after.
pub fn watch_stop(manager: &Arc<Manager>) -> Result<(), BridgeError> {
    let (press, presses) = mpsc::channel();
    let heard = Channel::new(move |_| {
        let _ = press.send(());
        Ok(())
    });
    manager.bridge().listen_stops(heard)?;
    let manager = Arc::clone(manager);
    std::thread::spawn(move || {
        for () in presses {
            stop_all(&manager);
        }
    });
    Ok(())
}
