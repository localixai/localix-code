//! What a person does to a server on this phone: make one, start, stop, repair, rename, remove,
//! add agents, give its agents a key; and what the server does on its own: end. Each answers at
//! once with the server as it is now; a step that takes time runs on its own thread and is told
//! as it moves.

use std::collections::BTreeMap;
use std::io;
use std::net::{Ipv4Addr, TcpListener};
use std::sync::Arc;

use tauri::{AppHandle, Manager as _, Wry};

use super::guest::KEYS;
use super::manager::{After, Manager, Phase, ServerView};
use super::plan::{Agent, System, whole};
use super::run;
use super::serve;
use super::system;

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

fn missing() -> io::Error {
    io::Error::new(io::ErrorKind::NotFound, "no such server")
}

fn busy(manager: &Manager, id: &str) -> bool {
    manager.lock().get(id).is_some_and(|live| {
        matches!(
            live.phase,
            Phase::Installing | Phase::Starting | Phase::Stopping
        )
    })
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
/// not yet taken, then `localixd serve`.
pub fn start(manager: &Arc<Manager>, id: &str) -> io::Result<ServerView> {
    let record = manager.shelf.read(id).ok_or_else(missing)?;
    if !busy(manager, id) {
        let agents: Vec<Agent> = record.agents.iter().copied().collect();
        let mut plan = crate::update::servers::at_start(manager, &record);
        plan.extend(whole(&agents, system_of(manager, id)));
        run::spawn(Arc::clone(manager), id.to_owned(), plan, false);
    }
    Ok(manager.view(&record))
}

/// Asks a running server to end; what was to follow its end is dropped (an update that waited
/// for it to be idle comes in at its next start).
pub fn stop(manager: &Manager, id: &str) {
    let pid = manager.lock().get(id).and_then(|live| live.pid);
    match pid {
        Some(pid) => {
            manager.update(id, |live| {
                live.phase = Phase::Stopping;
                live.then = None;
            });
            serve::stop(pid);
        }
        None => manager.update(id, |live| {
            if live.phase != Phase::Installing {
                live.phase = Phase::Stopped;
            }
        }),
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
/// and agents.
pub fn repair(manager: &Arc<Manager>, id: &str) -> io::Result<ServerView> {
    let record = manager.shelf.read(id).ok_or_else(missing)?;
    if busy(manager, id) {
        return Ok(manager.view(&record));
    }
    if after_end(manager, id, After::Repair) {
        return Ok(manager.view(&record));
    }
    manager.shelf.unmark(id)?;
    let agents: Vec<Agent> = record.agents.iter().copied().collect();
    let plan = whole(&agents, System::Unprepared);
    run::spawn(Arc::clone(manager), id.to_owned(), plan, true);
    Ok(manager.view(&record))
}

/// Gives a server another name.
pub fn rename(manager: &Manager, id: &str, name: &str) -> io::Result<ServerView> {
    let mut record = manager.shelf.read(id).ok_or_else(missing)?;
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
    let mut record = manager.shelf.read(id).ok_or_else(missing)?;
    record.agents.extend(agents.iter().copied());
    manager.shelf.write(&record)?;
    start(manager, id)
}

/// Stops a server and removes it with all it holds; how many bytes that freed.
pub fn remove(manager: &Manager, id: &str) -> io::Result<u64> {
    if !super::servers::valid_id(id) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            format!("invalid server id: {id}"),
        ));
    }
    let pid = manager.lock().remove(id).and_then(|live| live.pid);
    if let Some(pid) = pid {
        serve::stop(pid);
    }
    manager.keep_alive();
    manager.shelf.remove(id)
}

/// The bytes kept for every server, which stay when the last one is removed so the next is quick:
/// the prepared system and the npm cache the servers share.
pub fn kept_size(manager: &Manager) -> u64 {
    let files = std::path::Path::new(&manager.paths.files);
    super::base::kept_size(files) + super::servers::size_of(&super::files::npm_cache(manager))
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
    let record = manager.shelf.read(id).ok_or_else(missing)?;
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
    let record = manager.shelf.read(id).ok_or_else(missing)?;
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
    let pid = manager.lock().get(id).and_then(|live| live.pid);
    let Some(pid) = pid else { return false };
    manager.update(id, |live| {
        live.phase = Phase::Stopping;
        live.then = Some(then);
    });
    serve::stop(pid);
    true
}

/// A serve (process group `pid`) ended: stopped when asked, retired for an update that waited
/// for it, failed when neither (with its last line); what was to follow the end is done. The end
/// of a serve that is no longer the server's (one a start already gave up on) changes nothing.
pub fn ended(app: &AppHandle<Wry>, id: &str, pid: u32, last: &str) {
    let Some(manager) = app.try_state::<Arc<Manager>>() else {
        return;
    };
    let mut then = None;
    let moved = manager.update_quiet(id, |live| {
        if live.pid != Some(pid) {
            return;
        }
        live.pid = None;
        then = live.then.take();
        match live.phase {
            Phase::Stopping | Phase::Stopped => live.phase = Phase::Stopped,
            Phase::Running if then.is_some() => live.phase = Phase::Stopped,
            Phase::Running => {
                live.phase = Phase::Failed;
                live.why = Some(format!("localixd ended: {last}"));
            }
            Phase::Installing | Phase::Starting | Phase::Failed => {}
        }
    });
    let manager = Arc::clone(&manager);
    match then {
        Some(After::Start) => drop(start(&manager, id)),
        Some(After::Repair) => drop(repair(&manager, id)),
        Some(After::Update {
            choice,
            manual,
            restart,
        }) => drop(crate::update::servers::after_end(
            &manager, id, choice, manual, restart,
        )),
        None => {}
    }
    if moved {
        manager.keep_alive();
    }
}

/// Stops every server each time the person presses Stop in the notification.
pub fn watch_stop(manager: Arc<Manager>) {
    std::thread::spawn(move || {
        while manager.bridge().stop_pressed().is_ok() {
            stop_all(&manager);
        }
    });
}
