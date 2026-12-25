//! A server's files as the phone lays them out: the proot layout (with stand-ins for the `/proc`
//! files the app cannot read) and the files written into the system at every start (resolver,
//! hosts, the app's groups, the phone's trusted roots, the browser opener), since the phone's
//! network and roots change.

use std::fs;
use std::io::{self, Write as _};
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};

use super::inside::{Inside, own_folder};
use super::manager::Manager;
use super::proot::Layout;
use super::{cli, groups, guest};

/// Codex's settings in a server.
const CODEX: &str = "root/.codex/config.toml";

/// The groups a server's programs know by name.
const GROUP: &str = "etc/group";

/// The proot layout of a server, with stand-ins for the `/proc` files the app cannot read.
pub fn layout(manager: &Manager, id: &str) -> io::Result<Layout> {
    let dir = manager.shelf.dir(id);
    let fakes = dir.join("proc");
    let mut fake_proc = Vec::new();
    for (name, text) in guest::FAKE_PROC {
        if fs::read(Path::new("/proc").join(name)).is_ok() {
            continue;
        }
        own_folder(&fakes)?;
        let file = name.replace('/', "_");
        Inside::open(&fakes)?.replace(&file, text.as_bytes())?;
        fake_proc.push((fakes.join(file), name.to_owned()));
    }
    let shm = dir.join("shm");
    own_folder(&shm)?;
    let tmp = PathBuf::from(&manager.paths.cache).join("proot");
    fs::create_dir_all(&tmp)?;
    Ok(Layout {
        native: PathBuf::from(&manager.paths.native),
        root: manager.shelf.root(id),
        shm,
        tmp,
        fake_proc,
    })
}

/// A server's files: the system's ([`write_system_files`]) and Codex's settings for a phone; the
/// opener's folder is watched. Written at every start too, since the phone's network and roots
/// change.
pub fn write_guest_files(manager: &Manager, id: &str) -> io::Result<()> {
    let root = manager.shelf.root(id);
    write_system_files(manager, &root)?;
    let system = Inside::open(&root)?;
    codex(&system)?;
    cli_settings(&system, cli::on_phone)?;
    // A person who made it a link keeps theirs.
    drop(system.make_folders(guest::PROJECTS));
    if let Some(watcher) = &manager.watcher {
        watcher.add(id, &root);
    }
    Ok(())
}

/// Codex's settings for a phone. A person who made the file, or its folder, a link keeps theirs as
/// it is.
fn codex(system: &Inside) -> io::Result<()> {
    let existing = match system.read(CODEX) {
        Ok(text) => Some(text),
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(_) => return Ok(()),
    };
    let Some(text) = guest::codex_config(existing.as_deref()) else {
        return Ok(());
    };
    system.make_folders("root/.codex")?;
    system.replace(CODEX, text.as_bytes())
}

/// Localix CLI's settings as `change` makes them of what is there; none leaves them. A person who
/// made the file, or its folder, a link keeps theirs as it is.
pub fn cli_settings(
    system: &Inside,
    change: impl FnOnce(Option<&str>) -> Option<String>,
) -> io::Result<()> {
    let existing = match system.read(cli::SETTINGS) {
        Ok(text) => Some(text),
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(_) => return Ok(()),
    };
    let Some(text) = change(existing.as_deref()) else {
        return Ok(());
    };
    system.make_folders(cli::SETTINGS_FOLDER)?;
    system.replace(cli::SETTINGS, text.as_bytes())
}

/// The resolver, hosts, the app's groups, the phone's trusted roots and the browser opener, in the
/// system at `root`.
pub fn write_system_files(manager: &Manager, root: &Path) -> io::Result<()> {
    let system = Inside::open(root)?;
    system.replace(
        "etc/resolv.conf",
        guest::resolv_conf(&manager.bridge().resolvers()).as_bytes(),
    )?;
    system.replace("etc/hosts", guest::HOSTS.as_bytes())?;
    name_groups(&system)?;
    let mut roots = Vec::new();
    for dir in [
        "/apex/com.android.conscrypt/cacerts",
        "/system/etc/security/cacerts",
    ] {
        let Ok(entries) = fs::read_dir(dir) else {
            continue;
        };
        roots.extend(
            entries
                .filter_map(Result::ok)
                .filter_map(|e| fs::read_to_string(e.path()).ok()),
        );
        if !roots.is_empty() {
            break;
        }
    }
    system.make_folders("etc/ssl/certs")?;
    system.replace(
        guest::CA_BUNDLE,
        guest::ca_bundle(roots.iter().map(String::as_str)).as_bytes(),
    )?;
    system.make_folders("usr/local/bin")?;
    let mut opener = system.create(guest::OPENER)?;
    opener.write_all(guest::opener().as_bytes())?;
    opener.set_permissions(fs::Permissions::from_mode(0o755))?;
    for name in guest::OPENER_NAMES {
        system.link("xdg-open", name)?;
    }
    Ok(())
}

/// Names the app's own group ids in the system's `/etc/group` (`groups::with_groups`).
/// A file that does not read as text or is a link is left as it is: programs then show the ids bare.
fn name_groups(system: &Inside) -> io::Result<()> {
    let mut gids: Vec<u32> = rustix::process::getgroups()
        .map_err(io::Error::from)?
        .iter()
        .map(|gid| gid.as_raw())
        .collect();
    gids.push(rustix::process::getgid().as_raw());
    let existing = match system.read(GROUP) {
        Ok(text) => text,
        Err(error) if error.kind() == io::ErrorKind::NotFound => String::new(),
        Err(_) => return Ok(()),
    };
    match groups::with_groups(&existing, &gids) {
        Some(text) => system.replace(GROUP, text.as_bytes()),
        None => Ok(()),
    }
}
