//! What waits on a page for the agent's hands (TERM-136), by ask: a call made on a load, or a
//! picture. Kept so that nothing waits on a page that moved on or went: a navigation committed
//! makes every call made on an earlier load lost (it may have done its work before its document
//! went), and the page's end answers everything that waits with why. Pure: the teller tells what
//! this says.

use std::collections::HashMap;

use super::hands::Outcome;
use super::shot::Shooting;
use super::teller::Told;

/// At most this many pending requests wait on one page at once; older ones are settled.
pub(crate) const MOST_WAITS: usize = 64;

/// One thing that waits.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Waiting {
    /// A hands call, made on this load.
    Call(Option<String>),
    Shot,
}

fn settled(id: &str, ask: u64, was: Waiting, why: &str) -> Told {
    match was {
        Waiting::Call(epoch) => Told::Hands {
            id: id.to_owned(),
            ask,
            epoch,
            outcome: Outcome::Error(why.to_owned()),
        },
        Waiting::Shot => Told::Shot {
            id: id.to_owned(),
            ask,
            shooting: Shooting::Error(why.to_owned()),
        },
    }
}

/// Everything that waits on one page.
#[derive(Debug, Default)]
pub(crate) struct Waits {
    by_ask: HashMap<u64, Waiting>,
}

impl Waits {
    /// Settles the oldest waiting asks so adding `incoming` stays within [`MOST_WAITS`].
    fn trim_oldest(&mut self, id: &str, incoming: u64) -> Vec<Told> {
        if self.by_ask.contains_key(&incoming) || self.by_ask.len() < MOST_WAITS {
            return Vec::new();
        }
        let mut evicted = Vec::new();
        while self.by_ask.len() >= MOST_WAITS {
            let Some(&oldest) = self.by_ask.keys().min() else {
                break;
            };
            if let Some(was) = self.by_ask.remove(&oldest) {
                evicted.push(settled(id, oldest, was, "too many pending page requests"));
            }
        }
        evicted
    }

    /// Call `ask` is made on load `epoch`, returning any oldest waits evicted by [`MOST_WAITS`].
    pub(crate) fn call(&mut self, id: &str, ask: u64, epoch: Option<String>) -> Vec<Told> {
        let evicted = self.trim_oldest(id, ask);
        self.by_ask.insert(ask, Waiting::Call(epoch));
        evicted
    }

    /// Picture `ask` is being taken, returning any oldest waits evicted by [`MOST_WAITS`].
    pub(crate) fn shot(&mut self, id: &str, ask: u64) -> Vec<Told> {
        let evicted = self.trim_oldest(id, ask);
        self.by_ask.insert(ask, Waiting::Shot);
        evicted
    }

    /// Whether `ask` still waits.
    pub(crate) fn waits(&self, ask: u64) -> bool {
        self.by_ask.contains_key(&ask)
    }

    /// The probe's reply to call `ask`, carrying back `word`: told only when the word is the load
    /// the call was made on; any other is no reply of that call, which keeps waiting.
    pub(crate) fn replied(
        &mut self,
        id: &str,
        ask: u64,
        word: &str,
        outcome: Outcome,
    ) -> Option<Told> {
        let Some(Waiting::Call(epoch)) = self.by_ask.get(&ask) else {
            return None;
        };
        if epoch.as_deref().unwrap_or("") != word {
            return None;
        }
        self.answered(id, ask, outcome)
    }

    /// Call `ask` came to `outcome`: what to tell, none when it waits no more.
    pub(crate) fn answered(&mut self, id: &str, ask: u64, outcome: Outcome) -> Option<Told> {
        if !matches!(self.by_ask.get(&ask), Some(Waiting::Call(_))) {
            return None;
        }
        let Some(Waiting::Call(epoch)) = self.by_ask.remove(&ask) else {
            return None;
        };
        Some(Told::Hands {
            id: id.to_owned(),
            ask,
            epoch,
            outcome,
        })
    }

    /// Picture `ask` came to `shooting`: what to tell, none when it waits no more.
    pub(crate) fn shot_taken(&mut self, id: &str, ask: u64, shooting: Shooting) -> Option<Told> {
        if self.by_ask.get(&ask) != Some(&Waiting::Shot) {
            return None;
        }
        self.by_ask.remove(&ask);
        Some(Told::Shot {
            id: id.to_owned(),
            ask,
            shooting,
        })
    }

    /// A navigation committed: every call that waits is lost, in the order they were asked.
    pub(crate) fn committed(&mut self, id: &str) -> Vec<Told> {
        let mut calls: Vec<u64> = self
            .by_ask
            .iter()
            .filter(|(_, was)| matches!(was, Waiting::Call(_)))
            .map(|(ask, _)| *ask)
            .collect();
        calls.sort_unstable();
        calls
            .into_iter()
            .filter_map(|ask| self.answered(id, ask, Outcome::Lost(true)))
            .collect()
    }

    /// The page ends: everything that waits is told `why`, in the order it was asked.
    pub(crate) fn ended(&mut self, id: &str, why: &str) -> Vec<Told> {
        let mut all: Vec<(u64, Waiting)> = self.by_ask.drain().collect();
        all.sort_unstable_by_key(|(ask, _)| *ask);
        all.into_iter()
            .map(|(ask, was)| settled(id, ask, was, why))
            .collect()
    }
}

#[cfg(test)]
#[path = "waits_tests.rs"]
mod tests;
