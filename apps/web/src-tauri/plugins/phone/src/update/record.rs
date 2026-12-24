//! The small record of updates kept on disk between runs (`u/state.json`): when the manifest was
//! last read whole.

use std::fs;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::whole::write_whole;

/// What is kept between runs.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Record {
    /// When the manifest was last read whole, in seconds since the epoch.
    #[serde(default)]
    pub checked: Option<u64>,
}

impl Record {
    /// The record in folder `dir`; an empty one when there is none or it does not read.
    pub fn read(dir: &Path) -> Self {
        fs::read_to_string(dir.join("state.json"))
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    /// Writes it whole into `dir`.
    pub fn write(&self, dir: &Path) -> io::Result<()> {
        fs::create_dir_all(dir)?;
        let text = serde_json::to_vec(self).map_err(io::Error::other)?;
        write_whole(&dir.join("state.json"), &text, false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::Scratch;

    #[test]
    fn the_record_reads_back_and_a_broken_one_is_empty() -> io::Result<()> {
        let scratch = Scratch::new("update-record")?;
        assert_eq!(Record::read(scratch.path()), Record::default());
        let record = Record { checked: Some(42) };
        record.write(scratch.path())?;
        assert_eq!(Record::read(scratch.path()), record);
        fs::write(scratch.path().join("state.json"), "{")?;
        assert_eq!(Record::read(scratch.path()), Record::default());
        Ok(())
    }
}
