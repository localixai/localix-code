//! The daemon's folder `voice/`: every file that is whole, unpacked under its plain name, and
//! `kept.json`, which says of each file the digest it came with
//! and which languages the person chose. A file is here when `kept.json` has it by the digest of
//! this build's list and it is on the disk: one half moved, or of an earlier list, is not. Every
//! change is the keeper's alone (`keeper.rs`), one at a time, so there is nothing to lock; each waits
//! for the disk, so it is made where waiting is allowed.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use localixd_contracts::ext::voice::LanguageCode;
use localixd_core::{
    Level, Log, VoiceFound, VoiceItem, VoicePackFound, VoicePiece, VoiceSpeechFound,
};
use localixd_fs::builds;

mod kept;

pub(super) use kept::made;
use kept::{KEPT, Kept};

use super::Lines;
use super::installed::Made;
use super::manifest::{Bits, Manifest, Pack, Release, Shared};

/// How a folder something is being brought into begins its name.
pub(super) const COMING: &str = ".coming-";

/// The folder.
#[derive(Debug, Clone)]
pub(super) struct Folder {
    root: PathBuf,
    manifest: Manifest,
    kept: Kept,
    /// Whether that is what is on the disk: it could not be read otherwise, and says nothing of the files there.
    known: bool,
    log: Lines,
}

/// A file an item is brought as.
#[derive(Debug, Clone)]
pub(super) struct Part {
    /// Its name in the folder.
    pub(super) name: String,
    pub(super) release: Release,
    /// It is a net to be kept in so few bits.
    pub(super) bits: Option<Bits>,
}

impl From<&Shared> for Part {
    fn from(shared: &Shared) -> Self {
        Self {
            name: shared.file.clone(),
            release: shared.release.clone(),
            bits: shared.bits,
        }
    }
}

/// The files an item is brought as.
#[derive(Debug, Clone, Default)]
pub(super) struct Plan(pub(super) Vec<Part>);

impl Plan {
    /// The bytes to download.
    pub(super) fn size(&self) -> u64 {
        self.0.iter().map(|part| part.release.size).sum()
    }
}

impl Folder {
    /// The folder at `root`, as it is on the disk.
    pub(super) fn open(root: PathBuf, manifest: Manifest, log: Lines) -> Self {
        let kept = kept::read(&root, &log);
        Self {
            known: kept.is_some(),
            kept: kept.unwrap_or_default(),
            root,
            manifest,
            log,
        }
    }

    pub(super) fn root(&self) -> &Path {
        &self.root
    }

    pub(super) const fn kept(&self) -> &Kept {
        &self.kept
    }

    fn has(&self, name: &str, release: &Release) -> bool {
        let digest = self.kept.files.get(name);
        digest.is_some_and(|digest| digest == release.sha256.as_hex())
            && self.root.join(name).is_file()
    }

    /// What is left to download of `item`; none for a pack the list does not have.
    pub(super) fn plan(&self, item: &VoiceItem) -> Option<Plan> {
        match item {
            VoiceItem::Shared => {
                let shared = self.manifest.shared.iter();
                let files = shared.filter(|shared| !self.has(&shared.file, &shared.release));
                Some(Plan(files.map(Part::from).collect()))
            }
            VoiceItem::Pack(id) => {
                let pack = self.manifest.packs.iter().find(|pack| pack.id == *id)?;
                Some(Plan(vec![Part {
                    name: pack.file(),
                    release: pack.release.clone(),
                    bits: None,
                }]))
            }
            VoiceItem::Speech => {
                let speech = self.manifest.speech.iter();
                let files = speech.filter(|one| !self.has(&one.file, &one.release));
                Some(Plan(files.map(Part::from).collect()))
            }
        }
    }

    /// What the core starts with, where a voice can be heard; `microphone`, whether this machine
    /// records one itself; `speaks`, the languages a text can be said in, where one can.
    pub(super) fn found(&self, microphone: bool, speaks: Option<Vec<LanguageCode>>) -> VoiceFound {
        let shared = self.plan(&VoiceItem::Shared).map(|plan| {
            if plan.0.is_empty() {
                VoicePiece::Here
            } else {
                VoicePiece::Away { size: plan.size() }
            }
        });
        let packs = self.manifest.packs.iter().map(|pack| VoicePackFound {
            id: pack.id.clone(),
            languages: pack.languages.clone(),
            ends: pack.ends.clone(),
            size: pack.release.size,
            here: self.has(&pack.file(), &pack.release),
        });
        let files = &self.manifest.speech;
        let size = files.iter().map(|one| one.release.size).sum();
        let speaks = speaks.filter(|_| !files.is_empty());
        let here = files.iter().all(|one| self.has(&one.file, &one.release));
        VoiceFound {
            shared,
            packs: packs.collect(),
            languages: self.kept.languages.clone(),
            microphone,
            speech: speaks.map(|languages| VoiceSpeechFound {
                size,
                here,
                languages,
                model: self.manifest.speaks.clone(),
            }),
            hears: self.manifest.hears.clone(),
        }
    }

    /// Writes `next` as what is kept.
    fn keep(&mut self, next: Kept) -> Result<(), builds::Unpacked> {
        if next != self.kept {
            let text = serde_json::to_vec_pretty(&next).unwrap_or_default();
            builds::replace_private(&self.root.join(KEPT), &text)?;
            (self.kept, self.known) = (next, true);
        }
        Ok(())
    }

    /// Moves what was brought by `plan` into `from` to its place, each file on the disk before
    /// `kept.json` says it is here.
    ///
    /// # Errors
    /// [`builds::Unpacked::Io`]: nothing more of it is here than was.
    pub(super) fn put(&mut self, plan: &Plan, from: &Path) -> Result<(), builds::Unpacked> {
        let mut next = self.kept.clone();
        let mut moved = Vec::new();
        let all = plan.0.iter().try_for_each(|Part { name, release, .. }| {
            let (from, to) = (from.join(name), self.root.join(name));
            let io = |source| builds::Unpacked::Io {
                path: to.clone(),
                source,
            };
            let made = Made::of(&from).map_err(io)?;
            std::fs::rename(from, &to).map_err(io)?;
            moved.push(name);
            next.made.insert(name.clone(), made);
            next.files
                .insert(name.clone(), release.sha256.as_hex().to_owned());
            Ok(())
        });
        let put = all.and_then(|()| self.keep(next));
        if put.is_err() {
            // No file is here that nothing says is.
            for name in moved {
                self.remove(name);
            }
        }
        put
    }

    /// Deletes a pack's file, forgotten first so that one half deleted is not here.
    pub(super) fn delete(&mut self, item: &VoiceItem) {
        let names: Vec<String> = match item {
            VoiceItem::Shared => Vec::new(),
            VoiceItem::Pack(id) => {
                let packs = self.manifest.packs.iter();
                packs
                    .filter(|pack| pack.id == *id)
                    .map(Pack::file)
                    .collect()
            }
            VoiceItem::Speech => {
                let speech = self.manifest.speech.iter();
                speech.map(|one| one.file.clone()).collect()
            }
        };
        let Some(first) = names.first() else {
            return;
        };
        let mut next = self.kept.clone();
        next.forget(|name| names.contains(name));
        let kept = self.keep(next);
        self.said(first, kept.map_err(|error| error.to_string()));
        for name in names {
            self.remove(&name);
        }
    }

    /// The file `name` could not be read, or was nothing to hear or speak with. Where it is not what was installed it is here no
    /// more, and its item is to be brought again: that item, and the bytes to download.
    pub(super) fn spoilt(&mut self, name: &str) -> Option<(VoiceItem, u64)> {
        let has = |files: &[Shared]| files.iter().any(|shared| shared.file == name);
        let pack = (self.manifest.packs.iter()).find(|pack| pack.file() == name);
        let item = match pack {
            Some(pack) => VoiceItem::Pack(pack.id.clone()),
            None if has(&self.manifest.shared) => VoiceItem::Shared,
            None if has(&self.manifest.speech) => VoiceItem::Speech,
            None => return None,
        };
        let is = match Made::of(&self.root.join(name)) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
                // It is not known what it is: another time it may be read.
                self.said(name, Err(error.to_string()));
                return None;
            }
            is => is.ok(),
        };
        // Of one whose size and digest nobody kept, that it could not be read is all that is known.
        if !self.kept.files.contains_key(name)
            || is.is_some() && is.as_ref() == self.kept.made.get(name)
        {
            return None;
        }
        let mut next = self.kept.clone();
        next.forget(|one| one == name);
        let kept = self.keep(next);
        self.said(name, kept.map_err(|error| error.to_string()));
        self.remove(name);
        let size = self.plan(&item)?.size();
        Some((item, size))
    }

    /// Keeps the languages the person chose.
    pub(super) fn choose(&mut self, languages: Vec<LanguageCode>) {
        let next = Kept {
            languages,
            ..self.kept.clone()
        };
        let kept = self.keep(next);
        self.said(KEPT, kept.map_err(|error| error.to_string()));
    }

    /// Deletes what a daemon that ended first left half brought, and the files of an earlier list: of this one's, those nothing says
    /// are here, for it ended as they were moved to their place.
    pub(super) fn sweep(&mut self) {
        let entries = std::fs::read_dir(&self.root)
            .into_iter()
            .flatten()
            .flatten();
        for entry in entries {
            if entry.file_name().to_string_lossy().starts_with(COMING) {
                builds::remove_all(&entry.path());
            }
        }
        let shared = self.manifest.shared.iter().chain(&self.manifest.speech);
        let listed: BTreeMap<String, String> = shared
            .map(|shared| (shared.file.clone(), &shared.release))
            .chain((self.manifest.packs.iter()).map(|pack| (pack.file(), &pack.release)))
            .map(|(name, release)| (name, release.sha256.as_hex().to_owned()))
            .collect();
        let mut next = self.kept.clone();
        next.forget(|name| listed.get(name) != self.kept.files.get(name));
        let before = self.kept.files.keys();
        let unsaid = listed.keys().filter(|_| self.known);
        let gone: BTreeSet<String> = (before.chain(unsaid))
            .filter(|name| !next.files.contains_key(*name))
            .cloned()
            .collect();
        let kept = self.keep(next);
        self.said(KEPT, kept.map_err(|error| error.to_string()));
        for name in gone {
            self.remove(&name);
        }
    }

    /// Removes a file `kept.json` named: a name of ours, never one that leaves the folder.
    fn remove(&self, name: &str) {
        let path = Path::new(name);
        if path.file_name() != Some(path.as_os_str()) {
            return;
        }
        let removed = match std::fs::remove_file(self.root.join(path)) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.to_string()),
            Ok(()) | Err(_) => Ok(()),
        };
        self.said(name, removed);
    }

    /// A change that failed is said in the log; what the core was told stands until the next start.
    fn said(&self, name: &str, done: Result<(), String>) {
        if let Err(error) = done {
            let line = Log::new(Level::Warn, "voice.folder").with("file", name);
            self.log.write(&line.with("error", error));
        }
    }
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken expectation is the test's failure"
)]
mod tests;
