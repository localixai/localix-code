//! The two files a server is made of, put into it: the whole system, and localixd beside it. A build
//! that carries them ([`pins::CARRIED`]) reads each where it lies in the APK (an uncompressed asset,
//! [`Bridge::asset`](super::bridge::Bridge::asset)), so nothing is copied out first. Any other
//! downloads each into the app's cache, a folder a server so that two set up at once never write one
//! file: taken up again where it stopped, waiting while there is no network, held to its size and
//! SHA-256 before a byte of it is used, and taken away once it is unpacked.

use std::fs;
use std::io::{self, Read, Seek as _, SeekFrom};
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};

use localix_code_update::Download;
use localix_code_update::fetch::held as bytes_held;
use localix_code_update::patient::{self, Now, Pace};

use super::arrival::{self, Share, UNPACKING, WAITING, downloading, or_its_own};
use super::held;
use super::inside::Inside;
use super::manager::Manager;
use super::pins;
use super::plan::Taken;
use super::run::{Teller, untold};
use super::servers::{remove_tree, set_mode, size_of};
use super::unpack::unpack;

/// Where localixd stands in a system.
const PROGRAM: &str = "usr/local/bin/localixd";
/// Beside it, while it is written.
const ASIDE: &str = "usr/local/bin/localixd.new";

/// One of the two files: its asset in a build that carries it, else its download.
struct Packed {
    asset: &'static str,
    download: &'static Download,
}

/// The system's archive (`scripts/android-system.sh`).
const SYSTEM: Packed = Packed {
    asset: "system.tar.zst",
    download: &pins::SYSTEM_FILE,
};
/// localixd, packed alone.
const LOCALIXD: Packed = Packed {
    asset: "localixd.zst",
    download: &pins::LOCALIXD_FILE,
};

/// A packed file that is here, checked and ready to unpack.
struct Found {
    bytes: io::Take<fs::File>,
    length: u64,
    /// Its name, whose end says how it is packed.
    name: String,
}

/// The folder of the downloads of server `id`.
fn folder(manager: &Manager, id: &str) -> PathBuf {
    Path::new(&manager.paths.cache).join("servers").join(id)
}

/// Takes away what was downloaded for server `id`. What stays after a failure is the cache's, which
/// Android clears.
pub(super) fn forget(manager: &Manager, id: &str) {
    drop(remove_tree(&folder(manager, id)));
}

/// Brings `packed` here for server `id` at `pace`, told by `teller`; `there` is how much of the server
/// it is unpacked over.
fn find(
    manager: &Manager,
    id: &str,
    packed: &Packed,
    there: u64,
    pace: &Pace,
    teller: &mut Teller<'_>,
    share: &mut Share,
) -> io::Result<Found> {
    if pins::CARRIED {
        let asset = manager
            .bridge()
            .asset(packed.asset)
            .map_err(io::Error::other)?;
        let mut file = fs::File::open(&asset.path)?;
        file.seek(SeekFrom::Start(asset.offset))?;
        return Ok(Found {
            bytes: file.take(asset.length),
            length: asset.length,
            name: packed.asset.to_owned(),
        });
    }
    let path = download(
        &folder(manager, id),
        packed.download,
        there,
        pace,
        teller,
        share,
    )?;
    let file = fs::File::open(&path)?;
    let length = file.metadata()?.len();
    Ok(Found {
        bytes: file.take(length),
        length,
        name: packed.download.file().to_owned(),
    })
}

/// Downloads `download` into the server's `folder`, apart from what an earlier app began there.
fn download(
    folder: &Path,
    download: &Download,
    there: u64,
    pace: &Pace,
    teller: &mut Teller<'_>,
    share: &mut Share,
) -> io::Result<PathBuf> {
    // Only a trial build comes with a pin that is not whole, or one served over plain http (`build.rs`).
    if let Some(why) = download.fault(true) {
        return Err(io::Error::other(format!(
            "This trial build has nothing to download: {why}"
        )));
    }
    let own: String = download.sha256.chars().take(12).collect();
    let into = folder.join(&own);
    fs::create_dir_all(&into)?;
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        if entry.file_name() != own.as_str() {
            remove_tree(&entry.path())?;
        }
    }
    let disk = rustix::fs::statvfs(&into)?;
    let needs = arrival::needs(download.size, bytes_held(download, &into), there);
    arrival::room(disk.f_bavail.saturating_mul(disk.f_frsize), needs)?;
    patient::fetch(download, &into, pace, &mut |now| {
        teller.go()?;
        match now {
            Now::Coming { have, of } => {
                teller.tell(Some(share.coming(have, of)), &downloading(have, of));
            }
            Now::Waiting => teller.tell(Some(share.now()), WAITING),
        }
        Ok(())
    })
    .map_err(arrival::ended)
}

/// Unpacks the system into server `id`'s folder. What of it is there already is replaced and the
/// person's own files stay, so taken again it repairs one.
pub(super) fn system(manager: &Manager, id: &str, teller: &mut Teller<'_>) -> io::Result<()> {
    let root = manager.shelf.root(id);
    let mut share = Share::default();
    let found = find(
        manager,
        id,
        &SYSTEM,
        size_of(&root),
        &Pace::default(),
        teller,
        &mut share,
    )?;
    unpack(
        io::BufReader::with_capacity(1 << 18, found.bytes),
        &root,
        &mut |read| {
            let done = share.unpacking(read, found.length, pins::CARRIED);
            teller.tell(Some(done), UNPACKING);
            teller.go()
        },
    )?;
    forget(manager, id);
    let tmp = root.join("tmp");
    fs::create_dir_all(&tmp)?;
    set_mode(&tmp, 0o1777)?;
    held::change(&manager.shelf.dir(id), |held| {
        held.ubuntu = Some(pins::UBUNTU.to_owned());
        held.node = Some(pins::NODE.to_owned());
    })
}

/// Puts this app's localixd into server `id`, unless the one there is as new: localixd brings
/// itself up to date when a person asks it to, and is never taken back. An older one that runs is no
/// reason to keep the server from starting: a newer one is tried for once, and when it cannot be had
/// the server starts with its own and the step is left for the next start.
pub(super) fn localixd(manager: &Manager, id: &str, teller: &mut Teller<'_>) -> io::Result<Taken> {
    let system = Inside::open(&manager.shelf.root(id))?;
    let mut runs = false;
    if system.file(PROGRAM).is_ok() {
        let ran = untold(manager, id, "localixd --version", teller)?;
        runs = ran.status.success();
        if runs && held::at_least(&ran.last(), pins::LOCALIXD) {
            return Ok(Taken::Whole);
        }
    }
    let mut share = Share::default();
    let pace = if runs { Pace::once() } else { Pace::default() };
    let found = find(manager, id, &LOCALIXD, 0, &pace, teller, &mut share);
    let found = if runs {
        match or_its_own(found)? {
            Some(found) => found,
            None => return Ok(Taken::Later),
        }
    } else {
        found?
    };
    teller.tell(
        Some(share.unpacking(0, found.length, pins::CARRIED)),
        UNPACKING,
    );
    system.make_folders("usr/local/bin")?;
    let mut program = system.create(ASIDE)?;
    if found.name.ends_with(".zst") {
        io::copy(&mut zstd::Decoder::new(found.bytes)?, &mut program)?;
    } else {
        io::copy(&mut flate2::read::GzDecoder::new(found.bytes), &mut program)?;
    }
    program.set_permissions(fs::Permissions::from_mode(0o755))?;
    drop(program);
    system.rename(ASIDE, PROGRAM)?;
    forget(manager, id);
    held::change(&manager.shelf.dir(id), |held| {
        held.localixd = Some(pins::LOCALIXD.to_owned());
    })?;
    Ok(Taken::Whole)
}
