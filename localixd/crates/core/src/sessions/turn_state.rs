//! Where a live session's turn stands, as the list shows it (`ai.localix/turn`): from the harness's
//! own reports (`state_update`: `running`, `requires_action`, `unknown`, `idle` with its stop
//! reason) and the questions open in it, and from the daemon's own word when it ends a turn its
//! harness could not. Each turn gets an id when it begins, never used again in the run, so its end
//! names it. Nothing here is a guess: a turn ends only when the harness or the daemon says so.

use localixd_contracts::ids::{SessionId, TurnId};
use localixd_contracts::meta::{TurnSource, TurnState, TurnStop, WaitingFor};
use serde_json::Value;

use super::asks::Kind;
use super::{Event, Sessions};
use crate::{World, machine};

/// What the harness last said of the session's work (`state_update`'s `state`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub(crate) enum Said {
    /// Nothing runs, or it said nothing yet.
    #[default]
    Idle,
    /// Its foreground work runs.
    Running,
    /// Its foreground work waits on the person.
    RequiresAction,
    /// It cannot see its foreground work now.
    Unknown,
}

impl Said {
    /// A `state_update`'s state; one this build does not know runs.
    pub(crate) fn of(update: &Value) -> Self {
        match update["state"].as_str() {
            Some("idle") => Self::Idle,
            Some("requires_action") => Self::RequiresAction,
            Some("unknown") => Self::Unknown,
            _ => Self::Running,
        }
    }
}

/// A stop reason as ACP and the daemon say it; one this build does not know is none.
pub(crate) fn stop_of(update: &Value) -> Option<TurnStop> {
    serde_json::from_value(update.get("stopReason")?.clone()).ok()
}

/// A turn as the list shows it: its state, what it waits for, its id, why it ended, who says so.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Shown {
    /// The state.
    pub state: TurnState,
    /// What a waiting turn waits for.
    pub waiting_for: Option<WaitingFor>,
    /// The turn running, waiting or last ended.
    pub turn: Option<TurnId>,
    /// Why an idle session's last turn ended.
    pub stop: Option<TurnStop>,
    /// Who says it.
    pub source: TurnSource,
}

impl Shown {
    /// A session no turn ran in yet.
    #[must_use]
    pub const fn first() -> Self {
        Self {
            state: TurnState::Idle,
            waiting_for: None,
            turn: None,
            stop: None,
            source: TurnSource::Harness,
        }
    }
}

impl Sessions {
    /// A turn begins: its id, made now.
    pub(super) fn new_turn(&mut self, world: &mut World, id: &SessionId) {
        let turn = TurnId::new(format!("t-{:016x}", world.random()));
        if let Some(live) = self.live.get_mut(id) {
            live.turn_id = Some(turn);
            live.stop = None;
        }
    }

    /// The turn as the list shows it now.
    fn shown(&self, id: &SessionId) -> Option<Shown> {
        let live = self.live.get(id)?;
        let kinds = (live.asks.iter()).filter_map(|number| self.asks.kind_of(*number));
        let waiting_for = kinds.fold(None, |found, kind| match (kind, found) {
            (Kind::Permission, _) | (_, Some(WaitingFor::Permission)) => {
                Some(WaitingFor::Permission)
            }
            (Kind::Form | Kind::Url, _) => Some(WaitingFor::Input),
        });
        let state = if waiting_for.is_some() || (live.running && live.said == Said::RequiresAction)
        {
            TurnState::Waiting
        } else if live.running && live.said == Said::Unknown {
            TurnState::Unknown
        } else if live.running {
            TurnState::Running
        } else {
            TurnState::Idle
        };
        let waiting_for = match state {
            TurnState::Waiting => waiting_for.or(Some(WaitingFor::Other)),
            TurnState::Idle | TurnState::Running | TurnState::Unknown => None,
        };
        let stop = (state == TurnState::Idle).then_some(live.stop).flatten();
        Some(Shown {
            state,
            waiting_for,
            turn: live.turn_id.clone(),
            stop,
            source: live.source,
        })
    }

    /// Raises `Turned` when the session's turn as a list shows it changed since last said.
    pub(super) fn turned(&mut self, world: &mut World, id: &SessionId) {
        let Some(shown) = self.shown(id) else {
            return;
        };
        let Some(live) = self.live.get_mut(id) else {
            return;
        };
        if shown != live.turn {
            live.turn = shown.clone();
            let at = world.now();
            world.emit(machine::Event::Sessions(Event::Turned {
                session: id.clone(),
                shown,
                at,
            }));
        }
    }
}
