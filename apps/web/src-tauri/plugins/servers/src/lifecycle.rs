//! What a person does to a server on this phone: make one, start, stop, repair, rename and remove
//! it; and what the server does on its own: end. Each answers at
//! once with the server as it is now; a step that takes time runs on its own thread and is told
//! as it moves.

use std::io;
use std::net::{Ipv4Addr, TcpListener};
use std::sync::{Arc, mpsc};
use std::time::Duration;

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager as _, Wry};

use super::files::layout;
use super::live::{After, Bye, Live, Phase};
use super::manager::{Manager, ServerView};
use super::plan::WHOLE;
use super::proot;
use super::run;
use super::serve;
use super::servers::Record;
use tauri::plugin::mobile::PluginInvokeError;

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

/// A new server, its install started.
pub fn create(manager: &Arc<Manager>, name: &str) -> io::Result<ServerView> {
    let seed = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos() as u64);
    let record = manager.shelf.create(name, seed)?;
    run::spawn(Arc::clone(manager), record.id.clone(), &WHOLE);
    Ok(manager.view(&record))
}

/// Starts a server: the steps not yet taken, then `localixd serve`. One that is stopping starts once it has stopped.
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
    run::spawn(Arc::clone(manager), record.id.clone(), &WHOLE);
}

/// Asks a server to end, be it running, starting or set up; what was to follow its end is dropped,
/// and a setup goes on from where it stopped at the next start.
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

/// Takes every step again, then starts: this app's system brought anew and unpacked over the server's (the person's
/// files kept), localixd, its setup and Localix CLI. One that is stopping is repaired once it has
/// stopped.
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
    run::spawn(Arc::clone(manager), id.clone(), &WHOLE);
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
    super::carried::forget(manager, id);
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

/// Turns the server's remote access on or off. localixd takes that only from a client on the
/// machine itself, which this app is not to it (it comes by the port, with a token): the server's own
/// `localixd remote` is, run in its system. Every client hears the change from localixd.
pub fn remote(manager: &Manager, id: &str, on: bool) -> io::Result<()> {
    manager.shelf.known(id)?;
    let line = if on {
        "localixd remote on"
    } else {
        "localixd remote off"
    };
    let command = proot::command(
        &layout(manager, id)?,
        &proot::guest_env(),
        &proot::shell(line),
    );
    let ran = serve::run(&command, &mut |_| {}, &mut |_| {})?;
    if ran.status.success() {
        Ok(())
    } else {
        Err(io::Error::other(ran.last()))
    }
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

/// When the server runs, stops it and does `then` once it has ended; false when it does not run.
pub fn after_end(manager: &Manager, id: &str, then: After) -> bool {
    let Some(Some(pid)) = manager.update(id, |live| live.stop_then(then)) else {
        return false;
    };
    serve::stop(pid);
    true
}

/// A serve (process group `pid`) ended: stopped when asked, started again when it retired by itself,
/// failed when neither (with its last line); what was to follow the end is done.
pub fn ended(app: &AppHandle<Wry>, id: &str, pid: u32, bye: &Bye) {
    let Some(manager) = app.try_state::<Arc<Manager>>() else {
        return;
    };
    let changed = manager.update_quiet(id, |live| live.ended(pid, bye));
    follow(&manager, id, changed);
}

/// Does `after` for a server that has stopped. It asks nothing of the stop itself, as a person's
/// Start does: one that came meanwhile holds.
fn carry_out(manager: &Arc<Manager>, id: &str, after: After) -> io::Result<()> {
    let record = manager.shelf.known(id)?;
    match after {
        After::Start => set_off(manager, &record),
        After::Repair => take_again(manager, &record)?,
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
pub fn watch_stop(manager: &Arc<Manager>) -> Result<(), PluginInvokeError> {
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
