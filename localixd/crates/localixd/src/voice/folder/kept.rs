//! `kept.json`: what the folder holds and was chosen, as it was written last.

use std::collections::BTreeMap;
use std::path::Path;

use localixd_contracts::ext::voice::LanguageCode;
use localixd_core::{Level, Log};
use serde::{Deserialize, Serialize};

use crate::voice::Lines;
use crate::voice::installed::Made;

/// Its name in the folder.
pub(super) const KEPT: &str = "kept.json";

/// What it says.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub(in crate::voice) struct Kept {
    /// Each file by its name, with the SHA-256 it came with.
    #[serde(default)]
    pub(in crate::voice) files: BTreeMap<String, String>,
    /// And what it was as it was put here: the same, unpacked or made small.
    #[serde(default)]
    pub(in crate::voice) made: BTreeMap<String, Made>,
    #[serde(default)]
    pub(in crate::voice) languages: Vec<LanguageCode>,
}

impl Kept {
    /// Says no more of the files that are `gone`.
    pub(super) fn forget(&mut self, gone: impl Fn(&String) -> bool) {
        self.files.retain(|name, _| !gone(name));
        self.made.retain(|name, _| !gone(name));
    }
}

/// What the file `name` in `root` was as it was installed; none, nobody kept that.
pub(in crate::voice) fn made(root: &Path, log: &Lines, name: &str) -> Option<Made> {
    read(root, log)?.made.remove(name)
}

/// The one in `root`: where there is none, nothing is kept; none, it does not read, and what is kept is not known.
pub(super) fn read(root: &Path, log: &Lines) -> Option<Kept> {
    let file = root.join(KEPT);
    let read = localixd_fs::read_text(&file).map_err(|error| error.to_string());
    let read = read.and_then(|text| {
        text.map_or_else(
            || Ok(Kept::default()),
            |text| serde_json::from_str(&text).map_err(|error| error.to_string()),
        )
    });
    read.inspect_err(|error| {
        let line = Log::new(Level::Warn, "voice.kept_unread").with("file", file.display());
        log.write(&line.with("error", error));
    })
    .ok()
}
