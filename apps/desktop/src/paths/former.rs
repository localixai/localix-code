//! What this app kept under the names it went by before, carried over to its own once, before
//! anything opens them: Localix Terminal's (`llxterm`) and LLX Desk 0.1.6's (`llx-desk`), as
//! the data folder (`~/.local/share/<name>`) and the database in it (`<name>.sqlite`, with its
//! `-wal` and `-shm`), the settings (`~/.config/<name>`), and on Linux the program the former
//! app's updater left in its folder. Each move is a rename, all of it or none: what cannot be
//! moved stays where it was under its old name, and the lines returned say what was done, for
//! the app's log.
//!
//! A folder the person named (`LLXCODE_DATA`, or 0.1.6's `LLX_DESK_DATA`) stays where it is;
//! only the database in it takes its new name. The newest name is carried first. An entry of
//! `FORMERS` can go, with its variables in `paths.rs` and its bridge archives in release.yml,
//! once no one updates from that app any more.

use std::io;
use std::os::unix::fs::MetadataExt as _;
use std::os::unix::io::AsRawFd as _;
use std::path::{Path, PathBuf};

/// A name this app went by before.
struct Former {
    /// What it named its folders, its runtime directory, its database and its program.
    pub name: &'static str,
    /// What it showed as its name; its bundle, `<app>.app`, is named again in `bundle.rs`.
    pub app: &'static str,
}

/// The names this app went by, newest first.
const FORMERS: [Former; 2] = [
    Former {
        name: "llxterm",
        app: "Localix Terminal",
    },
    Former {
        name: "llx-desk",
        app: "LLX Desk",
    },
];
/// This app's name for the same.
const NAME: &str = "llxcode";

/// The database's files under a former name and under this app's: moved together, or none of
/// them (SQLite finds its journal by the database's name).
fn database_files(former: &str) -> [(String, String); 3] {
    ["sqlite", "sqlite-wal", "sqlite-shm"]
        .map(|ext| (format!("{former}.{ext}"), format!("{NAME}.{ext}")))
}

/// The program a former app's install.sh and updater kept in the data folder on Linux, and what
/// its updater left beside it: no data, so never carried into a folder this app made itself.
fn program_files(former: &str) -> [String; 3] {
    [
        former.to_string(),
        format!("{former}.old"),
        format!("{former}.new"),
    ]
}

/// Where a run's files are, as its variables place them.
pub(super) struct Places<'a> {
    /// `$HOME`.
    pub home: Option<&'a Path>,
    /// `$XDG_DATA_HOME` when it is set: where the program is looked for, else under `home`.
    pub share: Option<&'a Path>,
    /// The data directory in use (`paths::data`).
    pub data: &'a Path,
    /// Whether the person named it: it then stays where it is.
    pub named: bool,
    /// The settings directory in use (`paths::config`).
    pub config: Option<&'a Path>,
    /// The program that runs, asked for once its folder has moved: on Linux the system names it
    /// by where it is then.
    pub exe: &'a dyn Fn() -> Option<PathBuf>,
}

/// Everything of the former apps' carried over, as the process's variables place it. A test
/// build and a build for development carry nothing: what they would move is the person's, in
/// use by the app they run. What was done, in words.
pub fn carry_over() -> Vec<String> {
    if cfg!(feature = "test-server") || cfg!(debug_assertions) {
        return vec![];
    }
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let share =
        (std::env::var_os("XDG_DATA_HOME").filter(|dir| !dir.is_empty())).map(PathBuf::from);
    let (data, config) = (super::data(), super::config());
    carry(&Places {
        home: home.as_deref(),
        share: share.as_deref(),
        data: &data,
        named: super::moved_data().is_some(),
        config: config.as_deref(),
        exe: &|| std::env::current_exe().ok(),
    })
}

/// [`carry_over`] for the places given.
pub(super) fn carry(places: &Places) -> Vec<String> {
    let mut said = vec![];
    let home_share = places.home.map(|home| home.join(".local").join("share"));
    for former in &FORMERS {
        let name = former.name;
        if let (false, Some(share)) = (places.named, &home_share) {
            said.extend(folder(name, &share.join(name), &share.join(NAME), true));
        }
        said.extend(database(name, places.data));
        if let Some(config) = places.config {
            said.extend(folder(name, &config.with_file_name(name), config, false));
        }
    }
    if let (Some(share), Some(exe)) = (
        places.share.map(Path::to_path_buf).or(home_share),
        (places.exe)(),
    ) {
        said.extend(program(&share, &exe));
    }
    said
}

/// The process that serves as a former app, when one holds its lock (`<name>-<uid>` in the
/// user's temporary directory), with the app's name: its data must not move under it.
pub fn former_server() -> Option<(libc::pid_t, &'static str)> {
    if cfg!(feature = "test-server") {
        return None;
    }
    // SAFETY: getuid takes nothing and cannot fail.
    let uid = unsafe { libc::getuid() };
    FORMERS.iter().find_map(|former| {
        let dir = super::user_temp().join(format!("{}-{uid}", former.name));
        held_by(&dir.join("desk.lock")).map(|pid| (pid, former.app))
    })
}

/// The pid written in `lock` while a process holds it; none when it is free or not there.
pub(super) fn held_by(lock: &Path) -> Option<libc::pid_t> {
    let file = std::fs::File::open(lock).ok()?;
    // A shared hold is refused while another has the lock. Taken, it is let go at once, not as
    // `file` closes: a program another thread starts meanwhile holds a copy of the descriptor
    // until it runs, and the hold with it.
    // SAFETY: flock on a descriptor this function owns.
    let free = unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_SH | libc::LOCK_NB) } == 0;
    if free {
        // SAFETY: as above.
        unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_UN) };
        return None;
    }
    let written = std::fs::read_to_string(lock).ok()?;
    written.trim().parse().ok().filter(|pid| *pid > 0)
}

/// Whether anything is at `path`, a link that leads nowhere included.
fn there(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok()
}

/// The folder `old` of the former app `former` carried to `new`: renamed whole when `new` is not
/// there; else what `new` lacks moved into it, unless it holds a database of its own (`data`),
/// when the person has used this app already and `old` is left as it is.
pub(super) fn folder(former: &str, old: &Path, new: &Path, data: bool) -> Vec<String> {
    if !old.is_dir() {
        return vec![];
    }
    let (from, to) = (old.display(), new.display());
    match std::fs::symlink_metadata(new) {
        Err(why) if why.kind() == io::ErrorKind::NotFound => whole(former, old, new, data),
        Err(why) => vec![format!("{from} stays: {to} cannot be read ({why})")],
        Ok(_) if !new.is_dir() => vec![format!("{from} stays: {to} is no folder")],
        Ok(_) if data && there(&new.join(&database_files(former)[0].1)) => {
            vec![format!(
                "{from} stays as it was: {to} has a database of its own"
            )]
        }
        Ok(_) => merged(former, old, new),
    }
}

/// `old` renamed `new`, then its database renamed in it; back as it was if that fails.
fn whole(former: &str, old: &Path, new: &Path, data: bool) -> Vec<String> {
    let (from, to) = (old.display(), new.display());
    if let Err(why) = std::fs::rename(old, new) {
        return vec![format!(
            "{from} stays: it could not be renamed {to} ({why})"
        )];
    }
    let renamed = match data {
        true => database_between(former, new, new),
        false => Ok(false),
    };
    match renamed {
        Ok(_) => vec![format!("{from} is now {to}")],
        Err(why) => {
            let back = std::fs::rename(new, old);
            let then = back.map_or_else(
                |undone| format!(", and it stays at {to}: {undone}"),
                |()| String::new(),
            );
            vec![format!("{from} stays: {why}{then}")]
        }
    }
}

/// What of `old` that `new` lacks moved into it, the database first, under their new names;
/// `old` removed when nothing is left in it.
fn merged(former: &str, old: &Path, new: &Path) -> Vec<String> {
    let (from, to) = (old.display(), new.display());
    let mut said = vec![];
    match database_between(former, old, new) {
        Ok(true) => said.push(format!("the database of {from} is now in {to}")),
        Ok(false) => {}
        Err(why) => said.push(format!("the database stays in {from}: {why}")),
    }
    let (programs, databases) = (program_files(former), database_files(former));
    let entries = std::fs::read_dir(old).map_or_else(|_| vec![], |dir| dir.flatten().collect());
    for entry in entries {
        let name = entry.file_name();
        let database = databases.iter().map(|(old, _)| old);
        if programs.iter().chain(database).any(|known| name == **known) {
            continue;
        }
        let into = new.join(&name);
        let shown = name.to_string_lossy();
        if there(&into) {
            said.push(format!("{from}/{shown} stays: {to} has its own"));
        } else if let Err(why) = std::fs::rename(entry.path(), &into) {
            said.push(format!("{from}/{shown} stays: {why}"));
        } else {
            said.push(format!("{from}/{shown} is now in {to}"));
        }
    }
    // Only an empty folder is removed.
    let _ = std::fs::remove_dir(old);
    said
}

/// The database in `dir` under its new name, when it is there under `former`'s and not yet
/// under the new. What was done, in words.
pub(super) fn database(former: &str, dir: &Path) -> Vec<String> {
    match database_between(former, dir, dir) {
        Ok(true) => vec![format!(
            "the database in {} is now {NAME}.sqlite",
            dir.display()
        )],
        Ok(false) => vec![],
        Err(why) => vec![format!("the database in {} stays: {why}", dir.display())],
    }
}

/// The database's files moved from `from` under `former`'s names to `to` under their new ones:
/// all of them, or none (those moved are moved back). Whether there was one to move; one there
/// under the new name already is left alone, and so is the old.
fn database_between(former: &str, from: &Path, to: &Path) -> Result<bool, String> {
    let files = database_files(former);
    if !there(&from.join(&files[0].0)) || there(&to.join(&files[0].1)) {
        return Ok(false);
    }
    if let Some((_, new)) = files.iter().find(|(_, new)| there(&to.join(new))) {
        return Err(format!("{} is there already", to.join(new).display()));
    }
    let mut moved: Vec<(PathBuf, PathBuf)> = vec![];
    for (old, new) in &files {
        let (old, new) = (from.join(old), to.join(new));
        if !there(&old) {
            continue;
        }
        if let Err(why) = std::fs::rename(&old, &new) {
            for (old, new) in moved.iter().rev() {
                let _ = std::fs::rename(new, old);
            }
            return Err(format!("{} could not be renamed: {why}", old.display()));
        }
        moved.push((old, new));
    }
    Ok(true)
}

/// On Linux, the program a former app's updater put at `share/<former>/<former>` (carried with
/// the data folder to `share/llxcode/<former>`, where the two are one) renamed where install.sh
/// puts this app's, `share/llxcode/llxcode`, so that this app finds itself installed and
/// updates. Only the program that runs (`exe`) is moved, and only to a place nothing holds.
pub(super) fn program(share: &Path, exe: &Path) -> Vec<String> {
    let to = share.join(NAME).join(NAME);
    if there(&to) {
        return vec![];
    }
    let places = FORMERS.iter().flat_map(|former| {
        [
            (former.name, share.join(NAME).join(former.name)),
            (former.name, share.join(former.name).join(former.name)),
        ]
    });
    let Some((former, from)) = places.into_iter().find(|(_, from)| same_file(from, exe)) else {
        return vec![];
    };
    let moved = (to.parent().map_or(Ok(()), std::fs::create_dir_all))
        .and_then(|()| std::fs::rename(&from, &to));
    let (from_shown, to_shown) = (from.display(), to.display());
    match moved {
        Ok(()) => {
            let _ = std::fs::remove_dir(share.join(former));
            vec![format!("the program {from_shown} is now {to_shown}")]
        }
        Err(why) => vec![format!("the program stays at {from_shown}: {why}")],
    }
}

/// Whether `a` and `b` are one file.
fn same_file(a: &Path, b: &Path) -> bool {
    match (std::fs::metadata(a), std::fs::metadata(b)) {
        (Ok(a), Ok(b)) => a.dev() == b.dev() && a.ino() == b.ino(),
        _ => false,
    }
}

#[cfg(test)]
#[path = "former_tests.rs"]
mod tests;
