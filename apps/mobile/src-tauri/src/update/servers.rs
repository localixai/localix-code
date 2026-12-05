//! Bringing updates into the servers on this phone: what each is offered, and when its steps are
//! taken ([`offer::when`]). A person's tap takes them now (a running server is stopped first and
//! started after). On their own, with automatic updates on, a stopped server takes them at its
//! next start, and a running one when no turn is in flight: its localixd follows its own program
//! file and retires once idle when that file is replaced, so the app gives it the same program as
//! a new file ([`trial::nudge`]) and takes the steps at its end. The steps themselves are the
//! runner's (`crate::local::run`, `crate::local::refresh`).

use std::path::Path;
use std::sync::{Arc, Mutex};

use crate::local::base::{self, Base};
use crate::local::held::Held;
use crate::local::lifecycle;
use crate::local::manager::{After, Manager, Phase, ServerView};
use crate::local::pins::{self, Pins};
use crate::local::plan::Step;
use crate::local::servers::Record;
use crate::local::{fetch, run, trial};

use super::offer::{self, Activity, Choice, Offer, When};
use super::store;

/// What is newer for a server that holds `held`.
pub fn offer_of(held: &Held, record: &Record) -> Offer {
    offer::offer(
        held,
        &pins::current(),
        store::manifest().as_ref(),
        &record.agents,
    )
}

fn offer_for(manager: &Manager, record: &Record) -> Offer {
    if !manager.shelf.has_system(&record.id) {
        return Offer::default();
    }
    offer_of(
        &crate::local::held::read(&manager.shelf.dir(&record.id)),
        record,
    )
}

fn activity(manager: &Manager, id: &str) -> (Activity, bool) {
    let live = manager.lock();
    let Some(live) = live.get(id) else {
        return (Activity::Idle, false);
    };
    let waiting = matches!(live.then, Some(After::Update { .. }));
    let activity = match live.phase {
        Phase::Running => Activity::Running,
        Phase::Stopped | Phase::Failed => Activity::Idle,
        Phase::Installing | Phase::Starting | Phase::Stopping => Activity::Busy,
    };
    (activity, waiting)
}

/// Brings `choice` into server `id`, now on a person's tap (`manual`) or as the automatic setting
/// says; the server as it is after.
pub fn update(
    manager: &Arc<Manager>,
    id: &str,
    choice: Choice,
    manual: bool,
) -> std::io::Result<ServerView> {
    let record = manager
        .shelf
        .read(id)
        .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound, "no such server"))?;
    let offered = offer_for(manager, &record);
    let any = !offer::steps(&offered, choice, manual, false).is_empty();
    let (activity, waiting) = activity(manager, id);
    match offer::when(store::auto(), manual, activity, any) {
        When::Now { restart: false } => {
            let steps = offer::steps(&offered, choice, manual, false);
            run::spawn(Arc::clone(manager), id.to_owned(), steps, false);
        }
        When::Now { restart: true } => {
            let then = After::Update {
                choice,
                manual,
                restart: true,
            };
            lifecycle::after_end(manager, id, then);
        }
        When::AtIdle if !waiting => {
            manager.update(id, |live| {
                live.then = Some(After::Update {
                    choice,
                    manual: false,
                    restart: true,
                });
            });
            if let Err(error) = trial::nudge(&manager.shelf.root(id)) {
                manager.update(id, |live| live.then = None);
                return Err(error);
            }
        }
        When::AtIdle | When::AtStart | When::Not => {}
    }
    Ok(manager.view(&record))
}

/// On its own: every server's updates, as the automatic setting says.
pub fn apply_all(manager: &Arc<Manager>) {
    for record in manager.shelf.list() {
        drop(update(manager, &record.id, Choice::All, false));
    }
}

/// The updates a server takes before its start, when they come in on their own.
pub fn at_start(manager: &Manager, record: &Record) -> Vec<Step> {
    if !store::auto() {
        return Vec::new();
    }
    offer::steps(&offer_for(manager, record), Choice::All, false, false)
}

/// A server whose end an update waited for has ended: its steps are taken, and it starts again
/// when it ran before.
pub fn after_end(
    manager: &Arc<Manager>,
    id: &str,
    choice: Choice,
    manual: bool,
    restart: bool,
) -> std::io::Result<ServerView> {
    let record = manager
        .shelf
        .read(id)
        .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound, "no such server"))?;
    let steps = offer::steps(&offer_for(manager, &record), choice, manual, restart);
    if steps.is_empty() {
        return if restart {
            lifecycle::start(manager, id)
        } else {
            Ok(manager.view(&record))
        };
    }
    run::spawn(Arc::clone(manager), id.to_owned(), steps, false);
    Ok(manager.view(&record))
}

/// The pins of a prepared system that waits for its newer localixd: carried in once a server
/// kept that localixd after its trial, so a localixd that does not start never reaches the system
/// new servers are copied from.
static WAITING: Mutex<Option<Pins>> = Mutex::new(None);

/// After the process took newer pins (`to`, from `from`): when they differ by localixd alone, the
/// prepared system of `from` waits for the new localixd's first kept trial ([`carried_after`]).
/// Anything else is prepared again at the next new server.
pub fn carry_later(from: &Pins, to: &Pins) {
    let mut waiting = WAITING
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if base::only_localixd(from, to) {
        // A second newer localixd before the first was kept leaves the oldest system waiting.
        waiting.get_or_insert_with(|| from.clone());
    }
}

/// A server kept localixd `version` after its trial: the prepared system waiting for it gets it
/// and the new key, so the next server is still copied rather than prepared again.
pub fn carried_after(manager: &Manager, version: &str) -> std::io::Result<()> {
    let to = pins::current();
    if to.localixd.version != version {
        return Ok(());
    }
    let Some(from) = WAITING
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .take()
    else {
        return Ok(());
    };
    let files = Path::new(&manager.paths.files);
    let old = Base::keyed(files, &base::key_for(&from));
    if !base::only_localixd(&from, &to) || !old.ready() {
        return Ok(());
    }
    let file = fetch::fetch(&to.localixd, &manager.shelf.cache(), &mut |_, _| {})?;
    let program = manager.shelf.cache().join("localixd.carry");
    let unpacked = crate::local::system::gunzip(&file, &program);
    let carried = unpacked.and_then(|()| old.carry(files, &to, &program));
    drop(std::fs::remove_file(&program));
    carried.map(drop)
}
