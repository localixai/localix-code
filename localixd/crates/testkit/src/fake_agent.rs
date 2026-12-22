//! The ids of the fake harness's own sessions: made by the daemon's `session/new`, or outside it
//! (the harness's own command line) by [`FakeSessions::outside`], which names the files it wrote.

use crate::Rng;

/// What the fake harness keeps.
#[derive(Debug, Default, Clone)]
pub struct FakeSessions {
    ids: Vec<String>,
    made: u64,
    outside: u64,
}

impl FakeSessions {
    /// The id of every session it has, in no order.
    #[must_use]
    pub fn all(&self) -> &[String] {
        &self.ids
    }

    /// `session/new`: its id, `h-<nnnn>`, all of one width so no id is the start of another (a
    /// session's file is found by its id in the file's name).
    pub fn new_session(&mut self) -> String {
        self.made += 1;
        let id = format!("h-{:04}", self.made);
        self.ids.push(id.clone());
        id
    }

    /// Something done outside the daemon, as the seed picks: a session made, one continued, or
    /// one deleted. The name of the file it wrote.
    pub fn outside(&mut self, rng: &mut Rng) -> String {
        let pick = rng.below(4);
        let id = if pick == 0 || self.ids.is_empty() {
            self.outside += 1;
            let id = format!("o-{:04}", self.outside);
            self.ids.push(id.clone());
            id
        } else {
            let at = rng.below(self.ids.len());
            if pick == 1 {
                self.ids.remove(at)
            } else {
                self.ids[at].clone()
            }
        };
        format!("{id}.jsonl")
    }
}
