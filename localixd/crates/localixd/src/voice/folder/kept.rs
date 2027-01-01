//! `kept.json`: what the folder holds and was chosen, as it was written last.

use std::collections::BTreeMap;
use std::path::Path;

use localixd_contracts::ext::voice::LanguageCode;
use localixd_core::{Level, Log};
use serde::{Deserialize, Serialize};

use crate::voice::Lines;

/// Its name in the folder.
pub(super) const KEPT: &str = "kept.json";

/// What it says.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub(in crate::voice) struct Kept {
    /// Each file by its name, with the SHA-256 it came with.
    #[serde(default)]
    pub(in crate::voice) files: BTreeMap<String, String>,
    #[serde(default)]
    pub(in crate::voice) languages: Vec<LanguageCode>,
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
