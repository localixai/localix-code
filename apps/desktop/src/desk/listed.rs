//! What changed in what is open since a chat's agent last listed it. Each caller's last listing
//! is kept under a version; a caller that gives that version back with `since` reads only the
//! tabs that are new or changed and the ones that closed, so looking again costs a line or two.

use std::collections::HashMap;

/// One tab's line in a listing, under the section it is in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Entry {
    pub section: &'static str,
    pub key: String,
    pub line: String,
}

/// A caller's last listing and its version.
struct Looked {
    version: u64,
    entries: Vec<Entry>,
}

/// The most callers remembered at once; past it all are forgotten and list whole again.
const MOST: usize = 256;

/// Every caller's last listing, by caller.
#[derive(Default)]
pub(super) struct Listings(HashMap<String, Looked>);

impl Listings {
    /// `entries` as `caller` reads them: whole, or what changed when `since` is the version it
    /// read last. `empty` is said when nothing is open. The listing becomes the caller's last.
    pub(super) fn answer(
        &mut self,
        caller: &str,
        entries: Vec<Entry>,
        since: Option<u64>,
        empty: &str,
    ) -> String {
        let old = self.0.get(caller);
        let version = match old {
            Some(old) if old.entries == entries => old.version,
            Some(old) => old.version.saturating_add(1),
            None => 1,
        };
        let text = match old.filter(|old| Some(old.version) == since) {
            Some(old) => changes(&old.entries, &entries, old.version, version),
            None => whole(&entries, version, empty),
        };
        if self.0.len() >= MOST && !self.0.contains_key(caller) {
            self.0.clear();
        }
        self.0
            .insert(caller.to_string(), Looked { version, entries });
        text
    }

    /// Lets go of a caller that is gone (its chat closed).
    pub(super) fn forget(&mut self, caller: &str) {
        self.0.remove(caller);
    }
}

/// Entries under their section headings, in their order.
fn grouped<'a>(entries: impl Iterator<Item = &'a Entry>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut section = None;
    for entry in entries {
        if section != Some(entry.section) && !entry.section.is_empty() {
            out.push(entry.section.to_string());
        }
        section = Some(entry.section);
        out.push(entry.line.clone());
    }
    out
}

fn whole(entries: &[Entry], version: u64, empty: &str) -> String {
    let body = match entries.is_empty() {
        true => empty.to_string(),
        false => grouped(entries.iter()).join("\n"),
    };
    format!("{body}\nVersion {version}.")
}

fn changes(old: &[Entry], new: &[Entry], since: u64, version: u64) -> String {
    if old == new {
        return format!("Nothing changed since version {since}.");
    }
    let changed = new.iter().filter(|entry| !old.contains(entry));
    let mut out = vec![format!("Since version {since}, now {version}:")];
    out.extend(grouped(changed));
    let closed: Vec<&str> = (old.iter())
        // A note with no key (nothing open yet) is not a tab that closed.
        .filter(|was| !was.key.is_empty() && new.iter().all(|entry| entry.key != was.key))
        .map(|was| was.key.as_str())
        .collect();
    if !closed.is_empty() {
        out.push(format!("Closed: {}", closed.join(", ")));
    }
    out.join("\n")
}

#[cfg(test)]
#[path = "listed_tests.rs"]
mod tests;
