//! A server's files as the phone lays them out: the proot layout (with stand-ins for the `/proc`
//! files the app cannot read), its programs' environment with the keys the person gave, and the
//! files written into the system at every start (resolver, hosts, the app's groups, the phone's
//! trusted roots, the browser opener), since the phone's network and roots change; the same for
//! the prepared system, which has no person's keys and no watch.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use super::manager::Manager;
use super::proot::{self, Layout};
use super::{groups, guest};

/// Sets a file's permission bits (an executable, the shared `/tmp`).
#[cfg(unix)]
pub fn set_mode(path: &Path, mode: u32) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(mode))
}

/// The proot layout of a server, with stand-ins for the `/proc` files the app cannot read and the
/// npm cache every server shares.
pub fn layout(manager: &Manager, id: &str) -> io::Result<Layout> {
    let root = manager.shelf.root(id);
    let mut layout = layout_at(manager, &manager.shelf.dir(id), root.clone())?;
    let cache = npm_cache(manager);
    fs::create_dir_all(&cache)?;
    fs::create_dir_all(root.join(NPM_CACHE.trim_start_matches('/')))?;
    layout.shared.push((cache, NPM_CACHE.to_owned()));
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

/// The proot layout of the system at `root`, its stand-ins kept in `dir`.
pub fn layout_at(manager: &Manager, dir: &Path, root: PathBuf) -> io::Result<Layout> {
    let fakes = dir.join("proc");
    let mut fake_proc = Vec::new();
    for name in guest::FAKE_PROC {
        if fs::read(Path::new("/proc").join(name)).is_ok() {
            continue;
        }
        let Some(text) = guest::fake_proc(name) else {
            continue;
        };
        fs::create_dir_all(&fakes)?;
        let host = fakes.join(name.replace('/', "_"));
        fs::write(&host, text)?;
        fake_proc.push((host, name.to_owned()));
    }
    let tmp = PathBuf::from(&manager.paths.cache).join("proot");
    fs::create_dir_all(&tmp)?;
    Ok(Layout {
        native: PathBuf::from(&manager.paths.native),
        root,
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
    let codex = root.join("root/.codex/config.toml");
    if let Some(text) = guest::codex_config(fs::read_to_string(&codex).ok().as_deref()) {
        fs::create_dir_all(codex.parent().unwrap_or(&root))?;
        fs::write(&codex, text)?;
    }
    if let Some(watcher) = &manager.watcher {
        watcher.add(id, &root);
    }
    Ok(())
}

/// The resolver, hosts, the app's groups, the phone's trusted roots and the browser opener, in the
/// system at `root`.
pub fn write_system_files(manager: &Manager, root: &Path) -> io::Result<()> {
    replace(
        &root.join("etc/resolv.conf"),
        guest::resolv_conf(&manager.bridge().resolvers()).as_bytes(),
    )?;
    replace(&root.join("etc/hosts"), guest::HOSTS.as_bytes())?;
    name_groups(&root.join("etc/group"))?;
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
    let bundle = root.join(guest::CA_BUNDLE);
    fs::create_dir_all(bundle.parent().unwrap_or(root))?;
    replace(
        &bundle,
        guest::ca_bundle(roots.iter().map(String::as_str)).as_bytes(),
    )?;
    let opener = root.join(guest::OPENER);
    fs::create_dir_all(opener.parent().unwrap_or(root))?;
    replace(&opener, guest::opener().as_bytes())?;
    set_mode(&opener, 0o755)?;
    for name in guest::OPENER_NAMES {
        let link = root.join(name);
        drop(fs::remove_file(&link));
        std::os::unix::fs::symlink("xdg-open", &link)?;
    }
    Ok(())
}

/// Writes a file as a new one, never into the file there: a file copied from the prepared system
/// might be read-only, and a server's change must never reach another's.
fn replace(path: &Path, bytes: &[u8]) -> io::Result<()> {
    drop(fs::remove_file(path));
    fs::write(path, bytes)
}

/// Names the app's own group ids in the system's `/etc/group` (`groups::with_groups`).
fn name_groups(file: &Path) -> io::Result<()> {
    let mut gids: Vec<u32> = rustix::process::getgroups()
        .map_err(io::Error::from)?
        .iter()
        .map(|gid| gid.as_raw())
        .collect();
    gids.push(rustix::process::getgid().as_raw());
    let existing = fs::read_to_string(file).unwrap_or_default();
    match groups::with_groups(&existing, &gids) {
        Some(text) => replace(file, text.as_bytes()),
        None => Ok(()),
    }
}
