//! What `git diff --numstat -z` says: the lines added and removed in each file, none for a
//! binary file. A rename is counted under the path it went to.

use std::collections::BTreeMap;

/// The lines a file gained and lost; none where Git counts none (a binary file).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) struct Counts {
    pub(super) added: Option<u32>,
    pub(super) removed: Option<u32>,
}

/// Each file's counts in `text`, by its path.
pub(super) fn parse(text: &str) -> BTreeMap<String, Counts> {
    let mut read = BTreeMap::new();
    let mut records = text.split('\0');
    while let Some(record) = records.next() {
        let mut fields = record.splitn(3, '\t');
        let (Some(added), Some(removed), Some(path)) =
            (fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        // A rename's paths follow as two records of their own: where from, where to.
        let path = if path.is_empty() {
            records.next();
            records.next()
        } else {
            Some(path)
        };
        if let Some(path) = path.filter(|path| !path.is_empty()) {
            let counts = Counts {
                added: added.parse().ok(),
                removed: removed.parse().ok(),
            };
            read.insert(path.to_string(), counts);
        }
    }
    read
}

#[cfg(test)]
#[path = "numstat_tests.rs"]
mod tests;
