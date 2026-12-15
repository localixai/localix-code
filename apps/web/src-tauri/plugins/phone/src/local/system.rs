//! The steps that make a server's system: preparing the phone's shared one (Ubuntu unpacked, its
//! packages, Node.js, localixd; `base`) and copying it into the server (`copy`). One server at a
//! time does these, under a lock, so two servers made together prepare it once.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, TryLockError};

use flate2::read::GzDecoder;

use super::base::{self, Base};
use super::copy;
use super::fetch::fetch;
use super::files::{layout_at, set_mode, write_system_files};
use super::guest;
use super::manager::Manager;
use super::pins::{self, Download};
use super::plan::Step;
use super::proot;
use super::run::{Teller, shell_in};

/// Held while the prepared system is made or copied.
static SYSTEM: Mutex<()> = Mutex::new(());

/// How many files are copied at once.
const COPIERS: usize = 4;

/// Takes the lock, telling the step that it waits when another server holds it.
pub(super) fn hold(teller: &mut Teller<'_>) -> MutexGuard<'static, ()> {
    match SYSTEM.try_lock() {
        Ok(guard) => guard,
        Err(TryLockError::Poisoned(poisoned)) => poisoned.into_inner(),
        Err(TryLockError::WouldBlock) => {
            teller.tell(None, "Waiting for another server's setup");
            SYSTEM
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner)
        }
    }
}

fn base(manager: &Manager) -> Base {
    Base::new(Path::new(&manager.paths.files))
}

/// Whether a step is done: the prepared system's own by its marks there, the rest by the server's.
pub fn is_done(manager: &Manager, id: &str, step: Step) -> bool {
    if step.shared() {
        base(manager).is_done(step)
    } else {
        manager.shelf.is_done(id, step)
    }
}

/// Marks a step done where its mark is kept.
pub fn mark(manager: &Manager, id: &str, step: Step) -> io::Result<()> {
    if step.shared() {
        base(manager).mark(step)
    } else {
        manager.shelf.mark(id, step)
    }
}

/// Whether the prepared system of the current pins may be copied.
pub fn ready(manager: &Manager) -> bool {
    base(manager).ready()
}

/// A repair's check: the prepared system is trusted only when its programs run; else it is
/// removed, to be prepared again.
pub(super) fn verify(manager: &Manager, teller: &mut Teller<'_>) -> io::Result<()> {
    let base = base(manager);
    if !base.dir().exists() {
        return Ok(());
    }
    teller.tell(None, "Checking the prepared system");
    let mut env = proot::guest_env();
    env.push(("HOME".to_owned(), "/tmp".to_owned()));
    let ran = base.ready()
        && layout_at(manager, base.dir(), base.root())
            .and_then(|layout| shell_in(&layout, &env, base::CHECK, teller))
            .is_ok();
    if ran { Ok(()) } else { base.remove() }
}

/// Takes one of the system's steps for server `id`.
pub(super) fn take(
    manager: &Manager,
    id: &str,
    step: Step,
    teller: &mut Teller<'_>,
) -> io::Result<()> {
    let base = base(manager);
    let root = base.root();
    let pins = pins::current();
    match step {
        Step::Ubuntu => {
            base.remove_others()?;
            base.remove()?;
            let file = download(manager, &pins.ubuntu, teller, 0.6)?;
            unpack(&file, &root, 0, teller, 0.6)?;
            fs::create_dir_all(root.join("tmp"))?;
            set_mode(&root.join("tmp"), 0o1777)
        }
        Step::Tools => tools(manager, &base, teller),
        Step::Node => {
            let file = download(manager, &pins.node, teller, 0.6)?;
            unpack(&file, &root.join("usr/local"), 1, teller, 0.6)
        }
        Step::Localixd => {
            let file = download(manager, &pins.localixd, teller, 0.9)?;
            let bin = root.join("usr/local/bin");
            fs::create_dir_all(&bin)?;
            let target = bin.join("localixd");
            drop(fs::remove_file(&target));
            gunzip(&file, &target)
        }
        Step::Copy => {
            copy_into(&base, &manager.shelf.root(id), teller)?;
            super::held::copied(&manager.shelf.dir(id), &pins)
        }
        Step::Setup | Step::Agent(_) | Step::Check | Step::Start => Ok(()),
        Step::UpdateSystem | Step::UpdateNode | Step::UpdateLocalixd | Step::UpdateAgent(_) => {
            Ok(())
        }
    }
}

/// Unpacks a gzip'd program into `target`, made executable.
pub fn gunzip(file: &Path, target: &Path) -> io::Result<()> {
    let mut out = fs::File::create(target)?;
    io::copy(&mut GzDecoder::new(fs::File::open(file)?), &mut out)?;
    drop(out);
    set_mode(target, 0o755)
}

/// Copies the prepared system into a server's root, telling the bytes.
fn copy_into(base: &Base, into: &Path, teller: &mut Teller<'_>) -> io::Result<()> {
    if !base.ready() {
        return Err(io::Error::other(
            "the prepared system is incomplete; Repair prepares it again",
        ));
    }
    teller.tell(None, "Reading the prepared system");
    let from = base.root();
    let survey = copy::survey(&from)?;
    let of = survey.bytes.max(1);
    let mb = |bytes: u64| bytes / 1_000_000;
    copy::copy(&from, into, &survey, COPIERS, &mut |have| {
        teller.tell(
            Some((have, of)),
            &format!("Copying {} of {} MB", mb(have), mb(of)),
        );
    })
}

/// apt's sources and settings for a phone, then the packages the agents need, in the prepared
/// system.
fn tools(manager: &Manager, base: &Base, teller: &mut Teller<'_>) -> io::Result<()> {
    let root = base.root();
    write_system_files(manager, &root)?;
    fs::write(
        root.join("etc/apt/sources.list.d/ubuntu.sources"),
        guest::APT_SOURCES,
    )?;
    fs::write(
        root.join("etc/apt/apt.conf.d/99localix-code"),
        guest::APT_CONF,
    )?;
    teller.tell(None, "Reading the package lists");
    let layout = layout_at(manager, base.dir(), root)?;
    shell_in(&layout, &proot::guest_env(), guest::TOOLS, teller).map(drop)
}

/// Downloads into the cache; the download is `share` of the step.
pub(super) fn download(
    manager: &Manager,
    what: &Download,
    teller: &mut Teller<'_>,
    share: f64,
) -> io::Result<PathBuf> {
    let cache = manager.shelf.cache();
    fetch(what, &cache, &mut |have, of| {
        let mb = |bytes: u64| bytes / 1_000_000;
        let scaled = (have as f64 * share) as u64;
        teller.tell(
            Some((scaled, of)),
            &format!("Downloading {} of {} MB", mb(have), mb(of)),
        );
    })
}

/// Unpacks after a download that took `before` of the step.
pub(super) fn unpack(
    file: &Path,
    into: &Path,
    strip: usize,
    teller: &mut Teller<'_>,
    before: f64,
) -> io::Result<()> {
    let size = fs::metadata(file)?.len().max(1);
    let base = (size as f64 * before / (1.0 - before)) as u64;
    super::unpack::unpack(fs::File::open(file)?, into, strip, &mut |read| {
        teller.tell(Some((base + read, base + size)), "Unpacking");
    })?;
    Ok(())
}
