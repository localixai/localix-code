//! The prepared system: Ubuntu unpacked and set up for a phone, its packages installed, Node.js
//! and localixd in place, kept once per phone under `b/<key>` and copied into each new server, so
//! a later server skips the downloads, apt and the unpacking.
//!
//! It holds nothing of a server's own: no device token, no `daemon.toml`, no agent, no sign-in;
//! those are made in the server after the copy. It is prepared as its own folder during the first
//! server's setup rather than taken from a finished server, since a finished one already holds its
//! agents (npm puts them under `/usr/local`, beside Node.js) and its person's `/root`, and leaving
//! those out by name would break with the next agent's layout.
//!
//! Its key is a digest of everything it holds (the pinned downloads, the packages' command and
//! revision, apt's sources and settings): a change of any makes a new one, and the old one is
//! removed when the new one is prepared. A newer localixd alone is carried into the one there
//! ([`Base::carry`]) once a server kept it after its trial, since nothing else of it changes.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use super::guest;
use super::pins::{self, Pins};
use super::plan::{PREPARE, Step};
use super::servers::{remove_tree, size_of};

/// What a prepared system must hold to be copied: a step's mark can say done over a folder a
/// person's cleaner emptied.
pub const REQUIRED: [&str; 8] = [
    "bin/bash",
    "usr/bin/git",
    "usr/bin/curl",
    "usr/bin/unzip",
    "usr/lib/aarch64-linux-gnu/libatomic.so.1",
    "usr/local/bin/node",
    "usr/local/bin/npm",
    "usr/local/bin/localixd",
];

/// The programs a repair runs in the prepared system before it trusts it again.
pub const CHECK: &str = "node --version && npm --version && localixd --version && \
git --version && curl --version && unzip -v";

/// The prepared system's key for the pins the process takes now.
pub fn key() -> String {
    key_for(&pins::current())
}

/// The prepared system's key for `pins`: the first 16 hex digits of a digest of what it holds.
pub fn key_for(pins: &Pins) -> String {
    key_of(&[
        pins.ubuntu.file(),
        &pins.ubuntu.sha256,
        pins.node.file(),
        &pins.node.sha256,
        pins.localixd.file(),
        &pins.localixd.sha256,
        guest::TOOLS,
        &pins.system,
        guest::APT_SOURCES,
        guest::APT_CONF,
    ])
}

/// Whether `from` and `to` differ in localixd alone, so a prepared system of `from` becomes one
/// of `to` by its program replaced.
pub fn only_localixd(from: &Pins, to: &Pins) -> bool {
    from.localixd != to.localixd
        && Pins {
            localixd: to.localixd.clone(),
            ..from.clone()
        } == *to
}

fn key_of(parts: &[&str]) -> String {
    let mut hasher = Sha256::new();
    for part in parts {
        hasher.update(part.as_bytes());
        hasher.update([0]);
    }
    hasher
        .finalize()
        .iter()
        .take(8)
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// The prepared system's folder: `r/` its root, `done/` a mark per step taken.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Base {
    dir: PathBuf,
}

impl Base {
    /// The prepared system of the current pins, under the app's files folder `files`.
    pub fn new(files: &Path) -> Self {
        Self::keyed(files, &key())
    }

    /// The one of `key`.
    pub fn keyed(files: &Path, key: &str) -> Self {
        Self {
            dir: shelf_of(files).join(key),
        }
    }

    /// Its folder.
    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// Its root, the folder copied into a server.
    pub fn root(&self) -> PathBuf {
        self.dir.join("r")
    }

    /// Whether a step's mark says it was taken at its current pin.
    pub fn is_done(&self, step: Step) -> bool {
        fs::read_to_string(self.dir.join("done").join(step.mark()))
            .is_ok_and(|pin| pin == step.pin())
    }

    /// Marks a step taken.
    pub fn mark(&self, step: Step) -> io::Result<()> {
        let done = self.dir.join("done");
        fs::create_dir_all(&done)?;
        fs::write(done.join(step.mark()), step.pin())
    }

    /// Whether it may be copied: every step taken and what a server needs there.
    pub fn ready(&self) -> bool {
        let root = self.root();
        PREPARE.into_iter().all(|step| self.is_done(step))
            && REQUIRED
                .iter()
                .all(|path| fs::symlink_metadata(root.join(path)).is_ok())
    }

    /// Makes this prepared system (of older pins) the one of `to`, whose only change is localixd:
    /// `program` (the new localixd, unpacked and checked) put in place, its step marked at the new
    /// pin and the folder given the new key. Nothing is done when this one is not ready.
    pub fn carry(&self, files: &Path, to: &Pins, program: &Path) -> io::Result<bool> {
        if !self.ready() {
            return Ok(false);
        }
        let bin = self.root().join("usr/local/bin");
        let aside = bin.join("localixd.new");
        fs::copy(program, &aside)?;
        fs::rename(&aside, bin.join("localixd"))?;
        let done = self.dir.join("done");
        fs::write(done.join(Step::Localixd.mark()), to.localixd.file())?;
        let new = Self::keyed(files, &key_for(to));
        if new.dir != self.dir {
            remove_tree(&new.dir)?;
            fs::rename(&self.dir, &new.dir)?;
        }
        Ok(true)
    }

    /// Removes it, to be prepared again.
    pub fn remove(&self) -> io::Result<()> {
        remove_tree(&self.dir)
    }

    /// Removes every other prepared system: older pins'.
    pub fn remove_others(&self) -> io::Result<()> {
        let Some(shelf) = self.dir.parent() else {
            return Ok(());
        };
        let Ok(entries) = fs::read_dir(shelf) else {
            return Ok(());
        };
        for entry in entries {
            let path = entry?.path();
            if path != self.dir {
                remove_tree(&path)?;
            }
        }
        Ok(())
    }
}

/// The folder that holds the prepared systems.
pub fn shelf_of(files: &Path) -> PathBuf {
    files.join("b")
}

/// The bytes the prepared systems kept on this phone take (kept after the last server is removed).
pub fn kept_size(files: &Path) -> u64 {
    size_of(&shelf_of(files))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local::scratch::Scratch;

    #[test]
    fn the_key_follows_every_part_it_holds() {
        let pins = ["ubuntu-1", "node-1", "localixd-1", "apt-get install git"];
        let base = key_of(&pins);
        assert_eq!(base.len(), 16);
        assert!(base.bytes().all(|b| b.is_ascii_hexdigit()));
        assert_eq!(key_of(&pins), base, "the same pins, the same key");
        for at in 0..pins.len() {
            let mut changed = pins;
            changed[at] = "other";
            assert_ne!(key_of(&changed), base, "part {at} changes the key");
        }
        assert_ne!(
            key_of(&["ab", "c"]),
            key_of(&["a", "bc"]),
            "parts are kept apart"
        );
        assert_eq!(key(), key(), "the current key is stable");
    }

    fn fill(base: &Base) -> io::Result<()> {
        for path in REQUIRED {
            let at = base.root().join(path);
            fs::create_dir_all(at.parent().unwrap_or(Path::new("/")))?;
            fs::write(at, b"x")?;
        }
        Ok(())
    }

    #[test]
    fn it_is_ready_only_with_every_step_marked_and_its_programs_there() -> io::Result<()> {
        let scratch = Scratch::new("base")?;
        let base = Base::new(scratch.path());
        assert!(!base.ready());
        fill(&base)?;
        for step in PREPARE {
            assert!(!base.ready());
            base.mark(step)?;
        }
        assert!(base.ready());
        fs::remove_file(base.root().join("usr/local/bin/localixd"))?;
        assert!(!base.ready(), "a program gone makes it not ready");
        Ok(())
    }

    #[test]
    fn a_newer_localixd_is_carried_into_the_prepared_system_under_its_new_key() -> io::Result<()> {
        let scratch = Scratch::new("base-carry")?;
        let old = Base::keyed(scratch.path(), &key_for(&pins::BUILTIN));
        fill(&old)?;
        for step in PREPARE {
            old.mark(step)?;
        }
        let mut to = pins::BUILTIN;
        to.localixd.version = "0.7.0".into();
        to.localixd.url =
            "https://dl.localix.ai/localixd/0.7.0/localixd-0.7.0-linux-arm64.gz".into();
        assert!(only_localixd(&pins::BUILTIN, &to));
        let mut node = to.clone();
        node.node.version = "27.0.0".into();
        assert!(!only_localixd(&pins::BUILTIN, &node));
        let program = scratch.path().join("program");
        fs::write(&program, b"new localixd")?;
        assert!(old.carry(scratch.path(), &to, &program)?);
        let new = Base::keyed(scratch.path(), &key_for(&to));
        assert!(!old.dir().exists() && new.dir().exists());
        let held = fs::read(new.root().join("usr/local/bin/localixd"))?;
        assert_eq!(held, b"new localixd");
        let mark = fs::read_to_string(new.dir().join("done/localixd"))?;
        assert_eq!(mark, "localixd-0.7.0-linux-arm64.gz");
        Ok(())
    }

    #[test]
    fn a_new_key_removes_the_old_prepared_system_and_keeps_its_own() -> io::Result<()> {
        let scratch = Scratch::new("base-old")?;
        let old = Base::keyed(scratch.path(), "0000000000000000");
        fill(&old)?;
        let new = Base::new(scratch.path());
        fill(&new)?;
        assert!(kept_size(scratch.path()) >= 16);
        new.remove_others()?;
        assert!(!old.dir().exists());
        assert!(new.root().join("bin/bash").exists());
        new.remove()?;
        assert_eq!(kept_size(scratch.path()), 0);
        Ok(())
    }
}
