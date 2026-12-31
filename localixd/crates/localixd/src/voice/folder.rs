//! The daemon's folder `voice/`: every file that is whole, unpacked under its plain name, and
//! `kept.json`, which says of each file the digest it came with
//! and which languages the person chose. A file is here when `kept.json` has it by the digest of
//! this build's list and it is on the disk: one half moved, or of an earlier list, is not. Every
//! change is the keeper's alone (`keeper.rs`), one at a time, so there is nothing to lock; each waits
//! for the disk, so it is made where waiting is allowed.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use localixd_contracts::ext::voice::LanguageCode;
use localixd_core::{
    Level, Log, VoiceFound, VoiceItem, VoicePackFound, VoicePiece, VoiceSpeechFound,
};
use localixd_fs::builds;
use serde::{Deserialize, Serialize};

use super::Lines;
use super::manifest::{Bits, Manifest, Pack, Release, Shared};

/// What the folder holds and was chosen.
const KEPT: &str = "kept.json";
/// How a folder something is being brought into begins its name.
pub(super) const COMING: &str = ".coming-";

/// What `kept.json` says.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct Kept {
    /// Each file by its name, with the SHA-256 it came with.
    #[serde(default)]
    pub(super) files: BTreeMap<String, String>,
    #[serde(default)]
    pub(super) languages: Vec<LanguageCode>,
}

/// The folder.
#[derive(Debug, Clone)]
pub(super) struct Folder {
    root: PathBuf,
    manifest: Manifest,
    kept: Kept,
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

/// `kept.json` in `root`; one there is not, or that does not read, says nothing.
fn read(root: &Path, log: &Lines) -> Kept {
    let file = root.join(KEPT);
    let read = localixd_fs::read_text(&file).map_err(|error| error.to_string());
    let read = read.and_then(|text| {
        text.map_or_else(
            || Ok(Kept::default()),
            |text| serde_json::from_str(&text).map_err(|error| error.to_string()),
        )
    });
    read.unwrap_or_else(|error| {
        let line = Log::new(Level::Warn, "voice.kept_unread").with("file", file.display());
        log.write(&line.with("error", error));
        Kept::default()
    })
}

impl Folder {
    /// The folder at `root`, as it is on the disk.
    pub(super) fn open(root: PathBuf, manifest: Manifest, log: Lines) -> Self {
        Self {
            kept: read(&root, &log),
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
            self.kept = next;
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
        for Part { name, release, .. } in &plan.0 {
            let to = self.root.join(name);
            std::fs::rename(from.join(name), &to)
                .map_err(|source| builds::Unpacked::Io { path: to, source })?;
            next.files
                .insert(name.clone(), release.sha256.as_hex().to_owned());
        }
        self.keep(next)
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
        next.files.retain(|name, _| !names.contains(name));
        let kept = self.keep(next);
        self.said(first, kept.map_err(|error| error.to_string()));
        for name in names {
            self.remove(&name);
        }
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

    /// Deletes what a daemon that ended first left half brought, and the files of an earlier list.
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
        (next.files).retain(|name, digest| listed.get(name) == Some(digest));
        let before = self.kept.files.keys();
        let gone: Vec<String> = before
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
