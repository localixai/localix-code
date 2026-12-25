//! Bounded wait for opening a session in its harness (`session/resume`, `session/load`, or a
//! remake `session/new`, AGENTS.md S6, E5, LXD-047): one due moment (`Due::Open`) across all
//! openings in flight, extended whenever replay updates stream in so large histories never time
//! out while an unresponsive harness cannot wedge a session forever.

use std::time::Duration;

use localixd_contracts::acp::Error;
use localixd_contracts::frame::AskId;
use localixd_contracts::ids::SessionId;
use localixd_contracts::time::Now;

use super::{Due, Sessions};
use crate::effect::{Level, Log};
use crate::{World, machine};

/// How long an opening may wait without progress before failing with a timeout (S6).
pub const OPEN_MS: u64 = 30_000;

/// An opening currently waiting on a harness answer.
#[derive(Debug, Clone, Copy)]
pub(super) struct Opening {
    pub(super) due: Now,
    pub(super) ask: AskId,
    pub(super) replay: bool,
}

impl Sessions {
    /// Arms the opening deadline for `id`'s in-flight harness request `ask`.
    pub(super) fn arm_open(&mut self, world: &mut World, id: &SessionId, ask: AskId, replay: bool) {
        let due = world.now().after(Duration::from_millis(OPEN_MS));
        self.opening
            .insert(id.clone(), Opening { due, ask, replay });
        self.rearm_open(world);
    }

    /// Extends `id`'s opening deadline while replay updates are actively arriving.
    pub(super) fn touch_open(&mut self, world: &mut World, id: &SessionId) {
        if let Some(opening) = self.opening.get_mut(id) {
            opening.due = world.now().after(Duration::from_millis(OPEN_MS));
            self.rearm_open(world);
        }
    }

    /// Clears `id`'s opening deadline once the harness answered or the session left.
    pub(super) fn disarm_open(&mut self, world: &mut World, id: &SessionId) {
        if self.opening.remove(id).is_some() {
            self.rearm_open(world);
        }
    }

    /// Fails every session opening past its [`OPEN_MS`] deadline and withdraws its harness ask.
    pub(super) fn open_due(&mut self, world: &mut World) {
        let now = world.now();
        let late: Vec<(SessionId, Opening)> = self
            .opening
            .iter()
            .filter(|(_, opening)| opening.due <= now)
            .map(|(id, opening)| (id.clone(), *opening))
            .collect();
        for (id, opening) in late {
            self.opening.remove(&id);
            world.cancel_ask(opening.ask);
            let harness = self
                .live
                .get(&id)
                .map_or_default(|live| live.harness.as_str().to_owned());
            world.log(
                Log::new(Level::Warn, "session.open_timed_out")
                    .with("harness", harness)
                    .with("session", id.as_str()),
            );
            let error = Error::internal_error().data("opening the session timed out");
            self.not_opened(world, &id, opening.replay, error);
            if opening.replay {
                self.streams.counted(&id, |stream| stream.owes_end = true);
            }
        }
        self.rearm_open(world);
    }

    /// The one deadline for all openings in flight: the earliest due moment, or none (E5).
    fn rearm_open(&self, world: &mut World) {
        let next = self.opening.values().map(|opening| opening.due).min();
        world.due_at(machine::Due::Sessions(Due::Open), next);
    }
}
