//! The order agents are offered in: the lab's own first, then the best known by the people who
//! use them, then the rest as the registry lists them. Which agents come first is data, the one
//! list of `data/rank.json` (AGENTS.md D1), read here and nowhere else, so every client offers
//! them in one order and no branch names an agent.

use serde::Deserialize;

/// The list as built in.
const BUILT_IN: &str = include_str!("../data/rank.json");

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Rank {
    first: Vec<String>,
}

/// The ids offered first, in their order.
#[must_use]
pub fn built_in() -> Vec<String> {
    serde_json::from_str::<Rank>(BUILT_IN).map_or_else(|_| Vec::new(), |rank| rank.first)
}

/// `items` in the order offered: those `first` names in its order, then the rest as they came.
/// `id` reads an item's registry id.
pub fn ranked<T>(items: &mut [T], first: &[String], id: impl Fn(&T) -> &str) {
    items.sort_by_key(|item| {
        let id = id(item);
        first
            .iter()
            .position(|named| named == id)
            .unwrap_or(first.len())
    });
}

#[cfg(test)]
mod tests {
    use super::{built_in, ranked};

    #[test]
    fn the_built_in_list_reads_and_starts_with_the_labs_own_then_claude_and_codex() {
        let first = built_in();
        assert_eq!(first[..3], ["localix-cli", "claude-acp", "codex-acp"]);
        let mut seen = std::collections::BTreeSet::new();
        assert!(
            first.iter().all(|id| seen.insert(id)),
            "an id twice: {first:?}"
        );
    }

    #[test]
    fn named_ones_lead_in_their_order_and_the_rest_keep_the_registrys() {
        let first = vec!["b".to_owned(), "d".to_owned()];
        let mut items = vec!["a", "b", "c", "d", "e"];
        ranked(&mut items, &first, |item| item);
        assert_eq!(items, ["b", "d", "a", "c", "e"]);
    }

    #[test]
    fn a_named_id_the_registry_lacks_changes_nothing() {
        let first = vec!["gone".to_owned(), "c".to_owned()];
        let mut items = vec!["a", "c", "b"];
        ranked(&mut items, &first, |item| item);
        assert_eq!(items, ["c", "a", "b"]);
    }
}
