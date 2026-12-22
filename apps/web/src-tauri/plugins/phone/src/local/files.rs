//! A server's files as the phone lays them out: the proot layout (with stand-ins for the `/proc`
//! files the app cannot read), its programs' environment with the keys the person gave, and the
//! files written into the system at every start (resolver, hosts, the app's groups, the phone's
//! trusted roots, the browser opener), since the phone's network and roots change; the same for
//! the prepared system, which has no person's keys and no watch.

use std::fs;
use std::io::{self, Write as _};
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};

use super::inside::{Inside, own_folder};
use super::manager::Manager;
use super::proot::{self, Layout};
use super::{groups, guest};

/// Codex's settings in a server.
const CODEX: &str = "root/.codex/config.toml";

/// The groups a server's programs know by name.
const GROUP: &str = "etc/group";

/// The proot layout of a server, with stand-ins for the `/proc` files the app cannot read and the
/// npm cache every server shares.
pub fn layout(manager: &Manager, id: &str) -> io::Result<Layout> {
    let root = manager.shelf.root(id);
    let mut layout = layout_at(manager, &manager.shelf.dir(id), root.clone())?;
    let cache = npm_cache(manager);
    own_folder(&cache)?;
    // A server whose own folder for it is a link keeps a cache of its own there.
    let place = NPM_CACHE.trim_start_matches('/');
    if Inside::open(&root).is_ok_and(|system| system.make_folders(place).is_ok()) {
        layout.shared.push((cache, NPM_CACHE.to_owned()));
    }
    Ok(layout)
}

/// Where npm keeps the packages it fetched, inside a server: shared by every server, so an agent
/// a second server installs comes from the phone rather than the network. A server is no boundary
/// against another (they run as the same app), and npm checks every package by its digest.
pub const NPM_CACHE: &str = "/root/.npm/_cacache";

/// The npm cache's folder in the app.
pub fn npm_cache(manager: &Manager) -> PathBuf {
    PathBuf::from(&manager.paths.files).join("n")
}

/// The proot layout of the system at `root`, its stand-ins and its shared memory kept in `dir`.
pub fn layout_at(manager: &Manager, dir: &Path, root: PathBuf) -> io::Result<Layout> {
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
        root,
        shm,
        tmp,
        fake_proc,
        shared: Vec::new(),
    })
}

/// The environment of a server's programs: the system's, then the keys the person gave.
pub fn env(manager: &Manager, id: &str) -> Vec<(String, String)> {
    let mut env = proot::guest_env();
    let keys = manager.shelf.secret(id, "keys.json").unwrap_or_default();
    if let Ok(given) = serde_json::from_str::<std::collections::BTreeMap<String, String>>(&keys) {
        env.extend(given);
    }
    env
}

/// A server's files: the system's ([`write_system_files`]) and Codex's settings for a phone; the
/// opener's folder is watched. Written at every start too, since the phone's network and roots
/// change.
pub fn write_guest_files(manager: &Manager, id: &str) -> io::Result<()> {
    let root = manager.shelf.root(id);
    write_system_files(manager, &root)?;
    codex(&Inside::open(&root)?)?;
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
