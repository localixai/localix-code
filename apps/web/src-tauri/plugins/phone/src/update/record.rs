//! The small record of updates kept on disk between runs (`u/state.json`): when the manifest was
//! last read whole, and whether servers bring updates in on their own.

use std::fs;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

/// What is kept between runs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Record {
    /// When the manifest was last read whole, in seconds since the epoch.
    #[serde(default)]
    pub checked: Option<u64>,
    /// Whether servers bring updates in on their own.
    #[serde(default = "on")]
    pub auto: bool,
}

const fn on() -> bool {
    true
}

impl Default for Record {
    fn default() -> Self {
        Self {
            checked: None,
            auto: true,
        }
    }
}

impl Record {
    /// The record in folder `dir`; the defaults when there is none or it does not read.
    pub fn read(dir: &Path) -> Self {
        fs::read_to_string(dir.join("state.json"))
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    /// Writes it whole into `dir`.
    pub fn write(&self, dir: &Path) -> io::Result<()> {
        fs::create_dir_all(dir)?;
        let aside = dir.join("state.json.part");
        fs::write(&aside, serde_json::to_vec(self).map_err(io::Error::other)?)?;
        fs::rename(aside, dir.join("state.json"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local::scratch::Scratch;

    #[test]
    fn the_record_keeps_automatic_on_by_default_and_reads_back() -> io::Result<()> {
        let scratch = Scratch::new("update-record")?;
        assert_eq!(Record::read(scratch.path()), Record::default());
        assert!(Record::default().auto);
        let record = Record {
            checked: Some(42),
            auto: false,
        };
        record.write(scratch.path())?;
        assert_eq!(Record::read(scratch.path()), record);
        fs::write(scratch.path().join("state.json"), "{}")?;
        assert!(
            Record::read(scratch.path()).auto,
            "a record without the setting keeps it on"
        );
        Ok(())
    }
}
