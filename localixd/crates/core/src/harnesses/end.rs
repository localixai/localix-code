//! A harness process's end, as the pool sees it: let go at once (refused at `initialize`, idle),
//! its end still to come and forgotten when it does; ended on its own, its end counted towards the
//! cooldown and what was asked of it failed; stopped as the daemon ends.

use localixd_contracts::acp::Error;
use localixd_contracts::frame::AskId;
use localixd_contracts::ids::HarnessId;

use super::{Due, Event, Phase, states};
use crate::HarnessConn;
use crate::effect::Effect;
use crate::machine;
use crate::world::{Dest, World};

impl World {
    /// Drops an in-flight ask when its wait ends (a deadline, S6) and withdraws it on the harness
    /// (`$/cancel_request` at the edge) so a late reply is ignored cleanly.
    pub(crate) fn cancel_ask(&mut self, ask: AskId) {
        self.deadlines.disarm(&machine::Due::Pool(Due::Ask(ask)));
        if let Some(asked) = self.asks.remove(&ask)
            && let Dest::Harness(conn) = asked.to
        {
            self.withdraw_harness(conn, ask);
        }
    }

    /// A harness process failed to answer `initialize` within [`super::INITIALIZE_MS`]: it is
    /// stopped, counted toward cooldown, and every queued ask fails cleanly (S6).
    pub(crate) fn initialize_due(&mut self, conn: HarnessConn) {
        let Some(harness) = self.pool.by_conn.get(&conn).cloned() else {
            return;
        };
        let starting = self.pool.running.get(&harness).is_some_and(|running| {
            running.conn == conn && matches!(running.phase, Phase::Starting(_))
        });
        if !starting {
            return;
        }
        self.log(
            crate::Log::new(crate::Level::Warn, "harness.initialize_timed_out")
                .with("harness", harness.as_str()),
        );
        let now = self.now;
        self.pool.ended_at(&harness, now);
        self.emit(machine::Event::Pool(Event::NotStarted(harness.clone())));
        let refusal = self
            .pool
            .entry(&harness)
            .map_or_else(|| states::unknown(&harness), states::did_not_start);
        self.let_go(&harness, &refusal);
    }

    /// Lets the process serving `harness` go now: it is stopped, what was asked of it fails with
    /// `error`, and the next use starts another, while this one's end is still to come.
    pub(crate) fn let_go(&mut self, harness: &HarnessId, error: &Error) {
        let Some(running) = self.pool.running.remove(harness) else {
            return;
        };
        self.deadlines
            .disarm(&machine::Due::Pool(Due::Initialize(running.conn)));
        self.forget_idle(running.conn);
        self.pool.superseded.remove(&running.conn);
        if !matches!(running.phase, Phase::Waiting(_)) {
            self.out.push(Effect::Stop(running.conn));
        }
        self.emit(machine::Event::Pool(Event::Ended(harness.clone())));
        for (_, waiting) in self.asks_to(Dest::Harness(running.conn)) {
            self.failing.push((waiting, error.clone()));
        }
    }

    /// Stops a harness's process; its end comes back as an input.
    pub fn stop(&mut self, harness: &HarnessId) {
        if self
            .pool
            .running
            .get(harness)
            .is_some_and(|running| matches!(running.phase, Phase::Waiting(_)))
        {
            // Not started yet: nothing to stop, and nothing of it will run.
            return self.let_go(harness, &states::stopping(harness));
        }
        if let Some(running) = self.pool.running.get_mut(harness)
            && !matches!(running.phase, Phase::Stopping)
        {
            running.phase = Phase::Stopping;
            self.out.push(Effect::Stop(running.conn));
        }
    }

    /// A harness's process ended. One let go was failed and told already; the one serving its
    /// harness is forgotten, its end counted (unless the daemon stopped it as it ends), and what
    /// was asked of it failed: a start, as one that did not start.
    pub(crate) fn harness_ended(&mut self, conn: HarnessConn) {
        self.deadlines
            .disarm(&machine::Due::Pool(Due::Initialize(conn)));
        let Some(harness) = self.pool.by_conn.remove(&conn) else {
            return;
        };
        self.forget_idle(conn);
        self.pool.launched.remove(&conn);
        if self
            .pool
            .running
            .get(&harness)
            .is_none_or(|running| running.conn != conn)
        {
            return self.launch_waiting(&harness);
        }
        let Some(running) = self.pool.running.remove(&harness) else {
            return;
        };
        let error = match running.phase {
            Phase::Waiting(_) | Phase::Starting(_) => {
                self.pool.entry(&harness).map(states::did_not_start)
            }
            Phase::Ready | Phase::Stopping => None,
        }
        .unwrap_or_else(gone);
        if !matches!(running.phase, Phase::Stopping) {
            let now = self.now;
            self.pool.ended_at(&harness, now);
        }
        if matches!(running.phase, Phase::Waiting(_) | Phase::Starting(_)) {
            self.emit(machine::Event::Pool(Event::NotStarted(harness.clone())));
        }
        self.emit(machine::Event::Pool(Event::Ended(harness)));
        for (_, waiting) in self.asks_to(Dest::Harness(conn)) {
            self.failing.push((waiting, error.clone()));
        }
    }

    /// The daemon is ending: every harness is stopped and none started again.
    pub(crate) fn shut_down(&mut self) {
        self.pool.shutting_down = true;
        let running: Vec<HarnessId> = self.pool.running.keys().cloned().collect();
        for harness in &running {
            self.stop(harness);
        }
    }

    /// Whether the daemon is ending: every harness stopped and none started again.
    pub(crate) const fn shutting_down(&self) -> bool {
        self.pool.shutting_down
    }

    /// Whether the daemon is ending, nothing runs any more and the store has answered every
    /// write: what a client was told (an id, a move, a first turn) is on disk before the daemon
    /// ends (D5), however soon after its answer the client closes.
    pub(crate) fn ended(&self) -> bool {
        self.pool.shutting_down
            && !self.pool.any_running()
            && !self.asks.values().any(|asked| asked.to == Dest::Store)
    }
}

/// What a request in flight to a harness whose process ended fails with.
pub(super) fn gone() -> Error {
    Error::internal_error().data("the harness is gone")
}
