//! Turns run outside the daemon, seen in their harness's session files by the marks its
//! definition gives (`marks.rs`, D1): each file a watch names is read on from where its last read
//! stopped (`ReadCall::Lines`), each line held to the marks, and a turn begins or ends only when a
//! line says so; silence ends nothing (E5). What the files say is inferred (`source: observation`,
//! `confidence: inferred`). A turn seen to end is numbered for `sessions/since` once: never on a
//! fresh read (the first after the daemon started, or of a file replaced or cut shorter), whose
//! earlier lines are not known. Bounded: at most [`OBSERVED_MOST`] files.

use localixd_contracts::ids::{HarnessId, SessionId, TurnId};
use localixd_contracts::meta::{TurnEnded, TurnSource, TurnState, TurnStop};

use super::changes::Where;
use super::marks::Seen;
use super::outside::Outside;
use super::{Index, Waiting};
use crate::io::{Lines, LinesAsk, LinesPlace, ReadCall};
use crate::{World, machine};

/// The most session files followed by their marks at once; past it the oldest not being read is
/// forgotten, and read afresh when next written.
pub const OBSERVED_MOST: usize = 256;

/// One followed file: where its reading stands and the turn its lines last said.
#[derive(Debug, Clone, Default)]
pub(crate) struct Observed {
    place: Option<LinesPlace>,
    reading: bool,
    /// Written again while a read of it ran: read on once that one is in.
    again: bool,
    /// The turn running, or the last one; none before a line said anything.
    turn: Option<Outside>,
}

impl Index {
    /// Reads on each file `names` of `harness` names, when its harness gives turn marks.
    pub(crate) fn observe<'a>(
        &mut self,
        world: &mut World,
        harness: &HarnessId,
        names: impl Iterator<Item = &'a String>,
    ) {
        if !self.marks.contains_key(harness) {
            return;
        }
        for name in names {
            let key = (harness.clone(), name.clone());
            if !self.observed.contains_key(&key) && self.observed.len() >= OBSERVED_MOST {
                let idle = self.observed.iter().find(|(_, seen)| !seen.reading);
                let Some(oldest) = idle.map(|(key, _)| key.clone()) else {
                    continue;
                };
                self.observed.remove(&oldest);
            }
            let seen = self.observed.entry(key).or_default();
            if seen.reading {
                seen.again = true;
            } else {
                let from = seen.place;
                seen.reading = read(world, harness, name, from);
            }
        }
    }

    /// A read of `name` is in: its lines held to the marks, its session told when its turn moved.
    pub(crate) fn lines_read(
        &mut self,
        world: &mut World,
        (harness, name): (HarnessId, String),
        lines: Option<Lines>,
    ) {
        let session = self.session_named(&harness, &name);
        let Some(seen) = self.observed.get_mut(&(harness.clone(), name.clone())) else {
            return;
        };
        seen.reading = false;
        let Some(lines) = lines else {
            // The file cannot be read: where its turn stands is no longer seen.
            seen.place = None;
            if let Some(turn) = seen
                .turn
                .as_mut()
                .filter(|turn| turn.state == TurnState::Running)
            {
                turn.state = TurnState::Unknown;
            }
            return self.show(world, &harness, &name, session.as_ref());
        };
        let marks = self.marks.get(&harness).cloned();
        let mut ended = Vec::new();
        for line in &lines.lines {
            match marks.as_ref().and_then(|marks| marks.seen(line)) {
                Some(Seen::Began(turn)) => {
                    let turn = turn.map_or_else(|| made(world), TurnId::new);
                    seen.turn = Some(Outside::running(harness.clone(), turn, world.wall()));
                }
                Some(Seen::Ended(stop, turn)) => {
                    let was = seen.turn.take();
                    let running = was.as_ref().filter(|was| was.state != TurnState::Idle);
                    let turn = turn.map(TurnId::new).or_else(|| was.as_ref()?.turn.clone());
                    if running.is_some()
                        && !lines.fresh
                        && let Some(turn) = turn.clone()
                    {
                        ended.push((turn, stop));
                    }
                    seen.turn = Some(Outside::ended(harness.clone(), turn, stop, world.wall()));
                }
                None => {}
            }
        }
        seen.place = Some(lines.place);
        let again = lines.more || std::mem::take(&mut seen.again);
        if again {
            seen.reading = read(world, &harness, &name, Some(lines.place));
        }
        if let Some(session) = &session {
            for (turn, stop) in ended {
                self.observed_end(world, session, turn, stop);
            }
        }
        self.show(world, &harness, &name, session.as_ref());
    }

    /// The session of `harness` whose file `name` is: the one whose harness id it holds.
    fn session_named(&self, harness: &HarnessId, name: &str) -> Option<SessionId> {
        self.rows.in_harness(harness).into_iter().find(|id| {
            (self
                .rows
                .get(id)
                .and_then(|row| row.harness_session.as_deref()))
            .is_some_and(|theirs| name.contains(theirs))
        })
    }

    /// The turn the file `name` says, given to its session's row and told when it moved.
    pub(crate) fn show(
        &mut self,
        world: &mut World,
        harness: &HarnessId,
        name: &str,
        session: Option<&SessionId>,
    ) {
        let Some(session) = session else {
            return;
        };
        let key = (harness.clone(), name.to_owned());
        let Some(turn) = self.observed.get(&key).and_then(|seen| seen.turn.clone()) else {
            return;
        };
        if self.outside.get(session) != Some(&turn) {
            self.outside.insert(session.clone(), turn);
            self.tell_row(
                world,
                session,
                localixd_contracts::ext::sessions::SessionOp::Updated,
            );
        }
    }

    /// The turn the files of a session say, if any was seen yet.
    pub(crate) fn seen_turn(&self, harness: &HarnessId, id: &SessionId) -> Option<Outside> {
        let theirs = self.rows.get(id)?.harness_session.clone()?;
        (self.observed.iter())
            .filter(|((of, name), _)| of == harness && name.contains(theirs.as_str()))
            .find_map(|(_, seen)| seen.turn.clone())
    }

    /// The daemon runs a turn in a session: its file is its own now, and what was read of it
    /// outside no longer follows; read afresh when next written outside.
    pub(crate) fn unobserve(&mut self, id: &SessionId) {
        let Some(row) = self.rows.get(id).or_else(|| self.unturned.get(id)) else {
            return;
        };
        let (harness, theirs) = (row.harness.clone(), row.harness_session.clone());
        let Some(theirs) = theirs else {
            return;
        };
        self.observed.retain(|(of, name), seen| {
            seen.reading || of != &harness || !name.contains(theirs.as_str())
        });
    }

    /// A turn seen ended in a session's file, numbered once for `sessions/since`.
    fn observed_end(
        &mut self,
        world: &mut World,
        session: &SessionId,
        turn: TurnId,
        stop: TurnStop,
    ) {
        let (Some(row), Some(at)) = (self.rows.get(session), world.wall()) else {
            return;
        };
        let place = Where {
            folder: row.cwd.clone(),
            harness: row.harness.clone(),
        };
        let ended = TurnEnded {
            session_id: session.clone(),
            turn_id: turn,
            at,
            stop_reason: Some(stop.into()),
            source: TurnSource::Observation.into(),
            confidence: localixd_contracts::meta::TurnConfidence::Inferred.into(),
        };
        self.changes(world).turn_ended(place, ended);
    }
}

/// A turn's id the daemon makes when the file names none.
fn made(world: &mut World) -> TurnId {
    TurnId::new(format!("t-{:016x}", world.random()))
}

/// Asks `name`'s new lines from `from`; returns `true` if a read was issued.
fn read(world: &mut World, harness: &HarnessId, name: &str, from: Option<LinesPlace>) -> bool {
    let Some(root) = (world.pool().entry(harness)).and_then(|entry| entry.sessions_dir.clone())
    else {
        return false;
    };
    let path = format!("{}/{name}", root.trim_end_matches('/'));
    world.read(
        ReadCall::Lines(LinesAsk { path, from }),
        machine::Waiting::Index(Waiting::Lines(harness.clone(), name.to_owned())),
    );
    true
}
