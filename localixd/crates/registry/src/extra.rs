//! Entries the daemon adds to the ACP registry it reads: agents submitted to the registry and not
//! listed by it yet, so a person can add them as they add any other, checked against the same
//! SHA-256 (AGENTS.md D1: an agent is data, `data/extra.json`, in the registry's own form). An
//! entry the registry lists under the same id, well read or not, is the registry's: the extra one
//! goes away by itself once the registry takes it.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::LazyLock;

use serde_json::Value;

use crate::entry::Entry;
use crate::parse::{Parsed, parse_registry};
use crate::path::basename;
use crate::path_index::command_name;

/// The list as built in.
const BUILT_IN: &str = include_str!("../data/extra.json");

/// The list read once: its entries, and its `ignored` ids. A damaged list is no list (its test
/// keeps it whole).
static LIST: LazyLock<(Vec<Entry>, Vec<String>)> = LazyLock::new(|| {
    let json = serde_json::from_str::<Value>(BUILT_IN).unwrap_or_default();
    let ignored = json.get("ignored").and_then(Value::as_array);
    let ignored = (ignored.into_iter().flatten())
        .filter_map(|id| id.as_str().map(str::to_owned))
        .collect();
    let entries = parse_registry(&json).map_or_else(|_damaged| Vec::new(), |list| list.entries);
    (entries, ignored)
});

/// The built-in entries, as [`built_in`] gives them to keep.
pub(crate) fn entries() -> &'static [Entry] {
    &LIST.0
}

/// The built-in entries.
#[must_use]
pub fn built_in() -> Vec<Entry> {
    entries().to_vec()
}

/// Registry ids intentionally excluded from catalog listings and automatic detection (`ignored` in
/// `data/extra.json`, AGENTS.md D1).
#[must_use]
pub fn ignored() -> &'static [String] {
    &LIST.1
}

/// The commands the daemon's own list names, by the entry's id. What the list vouches for is the
/// command, never the id: the registry's own entry of that id may name another program.
#[derive(Debug)]
pub(crate) struct Vouched(BTreeMap<String, BTreeSet<String>>);

impl Vouched {
    /// Each built-in entry's command names on every platform, less a program's extension
    /// (`programs`), so an entry with a build for a platform the list has none for is known too.
    pub(crate) fn read(programs: &[String]) -> Self {
        let commands = |entry: &Entry| {
            entry
                .distribution
                .binary
                .iter()
                .flat_map(BTreeMap::values)
                .map(|target| {
                    let file = basename(&target.cmd);
                    command_name(file, programs).unwrap_or(file).to_owned()
                })
                .collect()
        };
        Self(
            entries()
                .iter()
                .map(|entry| (entry.id.clone(), commands(entry)))
                .collect(),
        )
    }

    /// Whether the list names the command `cmd` for `id`.
    pub(crate) fn names(&self, id: &str, (cmd, programs): (&str, &[String])) -> bool {
        self.0.get(id).is_some_and(|commands| {
            command_name(basename(cmd), programs).is_some_and(|name| commands.contains(name))
        })
    }
}

/// `parsed` without any `ignored` ids, with each of `extra` the registry does not list, and each
/// agent offered first by the name people know it by ([`rank`](crate::rank)).
#[must_use]
pub fn enriched(mut parsed: Parsed, extra: Vec<Entry>) -> Parsed {
    let omit = ignored();
    parsed.entries.retain(|entry| !omit.contains(&entry.id));
    parsed.refused.retain(|entry| !omit.contains(&entry.id));
    for entry in extra {
        if omit.contains(&entry.id) {
            continue;
        }
        let listed = parsed.entries.iter().any(|own| own.id == entry.id)
            || parsed.refused.iter().any(|own| own.id == entry.id);
        if !listed {
            parsed.entries.push(entry);
        }
    }
    crate::rank::told(&mut parsed.entries);
    parsed
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use serde_json::json;

    use super::{BUILT_IN, built_in, enriched, ignored};
    use crate::cache::RegistryCache;
    use crate::parse::parse_registry;

    #[test]
    fn an_agent_offered_first_is_told_by_the_name_people_know() {
        let entry = |id: &str, name: &str| {
            json!({ "id": id, "name": name, "version": "1.0.0", "description": "ACP wrapper",
                "distribution": { "npx": { "package": format!("{id}@1.0.0") } } })
        };
        let listed =
            json!({ "agents": [entry("claude-acp", "Claude Agent"), entry("other", "Other")] });
        let told = enriched(parse_registry(&listed).unwrap(), Vec::new()).entries;
        let names: Vec<&str> = told.iter().map(|entry| entry.name.as_str()).collect();
        assert_eq!(names, ["Claude Code", "Other"]);
        assert_eq!(told[1].description, "ACP wrapper");
    }

    #[test]
    fn ignored_ids_are_dropped_from_fetched_and_cached_entries() {
        let omit = ignored();
        assert_ne!(omit.len(), 0);
        let id = &omit[0];
        let raw = json!({
            "agents": [
                {
                    "id": id,
                    "name": "Ignored",
                    "version": "1.0.0",
                    "description": "d",
                    "distribution": { "npx": { "package": "ignored@1.0.0" } }
                },
                {
                    "id": "kept",
                    "name": "Kept",
                    "version": "1.0.0",
                    "description": "d",
                    "distribution": { "npx": { "package": "kept@1.0.0" } }
                }
            ]
        });
        let filtered = enriched(parse_registry(&raw).unwrap(), Vec::new());
        assert_eq!(
            filtered
                .entries
                .iter()
                .map(|entry| entry.id.as_str())
                .collect::<Vec<_>>(),
            vec!["kept"]
        );
        let cache = RegistryCache::parse(
            &json!({
                "url": "https://example.test/registry.json",
                "fetchedAt": "2026-12-17T00:00:00.000Z",
                "entries": raw["agents"],
                "icons": {}
            })
            .to_string(),
        )
        .unwrap();
        assert_eq!(
            cache
                .entries
                .iter()
                .map(|entry| entry.id.as_str())
                .collect::<Vec<_>>(),
            vec!["kept"]
        );
    }

    #[test]
    fn the_built_in_list_reads_whole() {
        let json = serde_json::from_str(BUILT_IN).unwrap();
        let parsed = parse_registry(&json).unwrap();
        assert!(parsed.refused.is_empty(), "{:?}", parsed.refused);
        assert_ne!(parsed.entries.len(), 0);
        assert_eq!(built_in(), parsed.entries);
    }

    #[test]
    fn an_extra_entry_comes_after_the_registrys_unless_the_registry_lists_its_id() {
        let extra = built_in();
        let id = extra[0].id.clone();
        let other = json!({ "agents": [{ "id": "other", "name": "Other", "version": "1.0.0",
            "description": "d", "distribution": { "npx": { "package": "other@1.0.0" } } }] });
        let added = enriched(parse_registry(&other).unwrap(), extra.clone());
        assert_eq!(added.entries.len(), 2);
        assert_eq!(added.entries[1].id, id);

        let mut taken = extra[0].clone();
        taken.name = "The registry's own".to_owned();
        let listed = crate::parse::Parsed {
            entries: vec![taken.clone()],
            refused: Vec::new(),
        };
        assert_eq!(enriched(listed, extra.clone()).entries, vec![taken]);

        let refused = json!({ "agents": [{ "id": id }] });
        let refused = enriched(parse_registry(&refused).unwrap(), extra);
        assert!(
            refused.entries.is_empty(),
            "a refused entry of its id is still the registry's"
        );
    }
}
