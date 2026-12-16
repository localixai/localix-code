//! How the registry's agents sign in in a terminal, which the registry does not say: the one list
//! of `data/sign_in.json` (AGENTS.md D1), read here and nowhere else, each entry a harness's id
//! and its `signIn` rules (`localixd_harness::sign_in`). [`ruled`] gives them to the installed or
//! found definition of that id when the definition has none of its own; a person's
//! `harnesses.toml` still changes or replaces them. Every variant is a flag its program's own
//! `--help` names, checked against the installed program, never by running a sign-in; a flow a
//! program's help does not show is left undeclared.

use localixd_harness::definition::HarnessDefinition;
use localixd_harness::rules::Bounded;
use localixd_harness::sign_in::SignInRule;
use serde::Deserialize;

/// The list as built in.
const BUILT_IN: &str = include_str!("../data/sign_in.json");

/// One harness's rules.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct SignIns {
    /// The registry's id of the harness.
    pub harness: String,
    /// Its rules: 1 to 8.
    pub sign_in: Bounded<SignInRule, 1, 8>,
}

/// The built-in list; a damaged one is no list (its test keeps it whole).
#[must_use]
pub fn built_in() -> Vec<SignIns> {
    serde_json::from_str(BUILT_IN).unwrap_or_default()
}

/// `definitions`, each given the rules of its id in `list` where it has none of its own.
#[must_use]
pub fn ruled(list: &[SignIns], definitions: &[HarnessDefinition]) -> Vec<HarnessDefinition> {
    (definitions.iter())
        .map(|definition| {
            let mut definition = definition.clone();
            let id = definition.id.as_str();
            if definition.sign_in.is_none()
                && let Some(own) = list.iter().find(|entry| entry.harness == id)
            {
                definition.sign_in = Some(own.sign_in.clone());
            }
            definition
        })
        .collect()
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use super::{BUILT_IN, built_in, ruled};

    #[test]
    fn the_built_in_list_reads_whole() {
        let list = built_in();
        assert_ne!(list.len(), 0);
        assert_eq!(list.len(), BUILT_IN.matches("\"harness\"").count());
    }

    #[test]
    fn every_harness_it_names_is_one_the_other_lists_know() {
        // AGENTS.md D1: no list names an agent the daemon's other data does not know.
        let adapters: Vec<String> = (crate::adapters::built_in().into_iter())
            .map(|adapter| adapter.harness)
            .collect();
        let known = |id: &str| known_by(&adapters, &crate::rank::built_in(), id);
        for entry in built_in() {
            assert!(
                known(&entry.harness),
                "{} is in no other list",
                entry.harness
            );
        }
        assert!(!known("someone-else"), "the check holds");
    }

    /// Whether `id` is named by the adapters' list or the rank's.
    fn known_by(adapters: &[String], rank: &[String], id: &str) -> bool {
        adapters.iter().chain(rank).any(|known| known == id)
    }

    #[test]
    fn a_definition_of_a_listed_id_takes_its_rules_where_it_has_none() {
        let definition = |id: &str, own: bool| {
            let mut value = serde_json::json!({ "id": id, "name": id, "argv": [id] });
            if own {
                value["signIn"] = serde_json::json!([{ "method": "own", "flow": "key" }]);
            }
            serde_json::from_value::<super::HarnessDefinition>(value).unwrap()
        };
        let list = built_in();
        let listed = list[0].harness.as_str();
        let given = [
            definition(listed, false),
            definition(listed, true),
            definition("someone-else", false),
        ];
        let ruled = ruled(&list, &given);
        assert_eq!(ruled[0].sign_in.as_ref(), Some(&list[0].sign_in));
        assert_eq!(ruled[1].sign_in, given[1].sign_in, "its own are kept");
        assert_eq!(ruled[2], given[2]);
    }
}
