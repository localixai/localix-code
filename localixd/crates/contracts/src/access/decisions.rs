//! A grant's decisions: one per capability. On the wire an object naming every capability this
//! build knows (the contract's `required`), so a grant that leaves one out does not parse, but for
//! [`Capability::LATER`], added after clients read grants: one of those left out is `Deny`, so
//! a client reads a daemon from before them, and a capability it cannot see is one it lacks; and
//! open both ways for a client reading a newer daemon (D3, ACP's enum rule): a capability this
//! build does not know is kept in [`Decisions::newer`], a decision it does not know is kept as it
//! came and read as [`Decision::Deny`] by [`Decisions::of`]: a client hides what it cannot tell
//! it may do. The daemon builds its grants from `access.toml`, never from the wire, so its own
//! decisions are always ones it knows.

use std::collections::BTreeMap;

use serde::de::Error as _;
use serde::{Deserialize, Deserializer, Serialize, Serializer};

use super::{Capability, Decision};
use crate::wire::{Open, Unknown};

/// One decision for every capability (module doc).
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Decisions {
    /// By [`Capability::index`], as [`Decisions::of`] reads them: one the wire said in a value
    /// this build does not know is `Deny` here and kept as it came in `kept`.
    known: [Decision; Capability::ALL.len()],
    /// What `known` cannot hold, as it came: a known capability's decision this build does not
    /// know, and every capability a newer daemon named that this build does not. Empty for every
    /// grant the daemon builds, so a grant stays small.
    kept: BTreeMap<Open<Capability>, Open<Decision>>,
}

impl Decisions {
    /// The same decision for every capability.
    #[must_use]
    pub const fn all(decision: Decision) -> Self {
        Self {
            known: [decision; Capability::ALL.len()],
            kept: BTreeMap::new(),
        }
    }

    /// The decision for `capability`; one this build does not know is [`Decision::Deny`].
    #[must_use]
    pub const fn of(&self, capability: Capability) -> Decision {
        self.known[capability.index()]
    }

    /// The decision for `capability` as the wire carried it, for a client to show.
    #[must_use]
    pub fn decided(&self, capability: Capability) -> Open<Decision> {
        self.kept
            .get(&Open::Known(capability))
            .cloned()
            .unwrap_or(Open::Known(self.of(capability)))
    }

    /// The capabilities a newer daemon decided that this build does not know, for a client to
    /// show as they came.
    pub fn newer(&self) -> impl Iterator<Item = (&Unknown, &Open<Decision>)> {
        self.kept
            .iter()
            .filter_map(|(capability, decision)| match capability {
                Open::Unknown(name) => Some((name, decision)),
                Open::Known(_) => None,
            })
    }

    /// These decisions with `capability` decided `decision`.
    #[must_use]
    pub fn with(mut self, capability: Capability, decision: Decision) -> Self {
        self.known[capability.index()] = decision;
        self.kept.remove(&Open::Known(capability));
        self
    }
}

impl Serialize for Decisions {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let known = Capability::ALL
            .iter()
            .map(|each| (Open::Known(*each), self.decided(*each)));
        let newer = self
            .newer()
            .map(|(name, decision)| (Open::Unknown(name.clone()), decision.clone()));
        serializer.collect_map(known.chain(newer))
    }
}

impl<'de> Deserialize<'de> for Decisions {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let named = BTreeMap::<Open<Capability>, Open<Decision>>::deserialize(deserializer)?;
        let mut decisions = Self::all(Decision::Deny);
        let mut seen = [false; Capability::ALL.len()];
        for (capability, decision) in named {
            if let Open::Known(known) = capability {
                seen[known.index()] = true;
                if let Some(read) = decision.get() {
                    decisions.known[known.index()] = read;
                    continue;
                }
            }
            decisions.kept.insert(capability, decision);
        }
        let missing = (Capability::ALL.iter())
            .find(|each| !seen[each.index()] && !Capability::LATER.contains(each));
        if let Some(missing) = missing {
            return Err(D::Error::custom(format_args!(
                "a grant decides every capability; {missing:?} is missing"
            )));
        }
        Ok(decisions)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A grant as a daemon of the same protocol wrote it, naming every capability but some.
    fn without(left_out: &[Capability]) -> serde_json::Value {
        let named: serde_json::Map<String, serde_json::Value> = (Capability::ALL.iter())
            .filter(|each| !left_out.contains(each))
            .map(|each| (each.as_str().to_owned(), serde_json::json!("allow")))
            .collect();
        serde_json::Value::Object(named)
    }

    #[test]
    fn a_grant_from_before_the_later_capabilities_reads_them_as_deny() {
        let read: Decisions = serde_json::from_value(without(&Capability::LATER)).unwrap();
        for later in Capability::LATER {
            assert_eq!(read.of(later), Decision::Deny, "{later:?}");
        }
        assert_eq!(read.of(Capability::SessionsRead), Decision::Allow);
    }

    #[test]
    fn a_grant_that_leaves_out_any_other_capability_does_not_parse() {
        let read = serde_json::from_value::<Decisions>(without(&[Capability::TerminalsShell]));
        assert!(read.is_err());
    }
}
