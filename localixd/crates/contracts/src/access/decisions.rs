//! A grant's decisions: one per capability. On the wire an object naming every capability this
//! build knows (the contract's `required`), so a grant that leaves one out does not parse; and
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
    known: [Decision; 17],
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
            known: [decision; 17],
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
        let mut seen = [false; 17];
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
        if let Some(missing) = Capability::ALL.iter().find(|each| !seen[each.index()]) {
            return Err(D::Error::custom(format_args!(
                "a grant decides every capability; {missing:?} is missing"
            )));
        }
        Ok(decisions)
    }
}
