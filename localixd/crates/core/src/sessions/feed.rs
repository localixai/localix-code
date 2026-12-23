//! The one way a session's updates reach its watchers: merged (`merge.rs`), numbered and kept
//! (`stream.rs`), then sent to each watcher that may read the session. Everything here runs to its
//! end within one step, so a watcher joins between two updates, never inside one: it is sent the
//! stream up to now and added to the watchers at once (`join`), and every update after reaches it
//! as a watcher. Nothing is lost or sent twice.
//!
//! Not here yet: a limit on how far behind a watcher may fall (past 8 MiB unread held, then told
//! `behind`), which needs the transport's unread bytes as an input.

use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::meta::MetaKey;
use localixd_contracts::stream::GapReason;
use serde_json::{Map, Value, json};

use super::Sessions;
use super::stream::Sent;
use crate::machine;
use crate::numbered::epoch_of;
use crate::{ConnId, World};

/// The ACP notification of a session update.
pub(super) const UPDATE: &str = "session/update";
/// `_ai.localix/session/gap`.
const GAP: &str = "_ai.localix/session/gap";

/// Where a joining client starts.
#[derive(Debug, Clone, PartialEq)]
pub(super) enum JoinFrom {
    /// After update `after` of the stream; `replay_complete` when it asked for history, with
    /// `ai.localix/history` when it was given only the newest part.
    After {
        after: u64,
        replay_complete: bool,
        older: Option<Value>,
    },
    /// With the whole history the stream holds (`Stream::whole`), then `replay_complete`.
    Whole,
}

impl JoinFrom {
    /// After update `after`, with nothing said of older history.
    pub(super) const fn after(after: u64, replay_complete: bool) -> Self {
        Self::After {
            after,
            replay_complete,
            older: None,
        }
    }
}

/// Whether a connection's device may read a session in `folder` of `harness`, as `session/list`
/// decides (S1).
pub(super) fn covers(world: &World, conn: ConnId, folder: &str, harness: &HarnessId) -> bool {
    world
        .peers()
        .get(conn)
        .is_some_and(|peer| crate::access::may_list(peer.grant(), Some(folder), harness))
}

/// Sends a client an update, its picker as the client's device may use it (`picker::shown`) in
/// the session's `folder`.
pub(super) fn send(world: &mut World, conn: ConnId, folder: &str, sent: Sent) {
    let note = super::picker::shown(world, conn, folder, sent);
    world.notify(conn, UPDATE, note);
}

impl Sessions {
    /// The session's stream, made with a fresh epoch when it has none.
    pub(super) fn ensure_stream(&mut self, world: &mut World, id: &SessionId) {
        if self
            .streams
            .ensure(id, || epoch_of(world.random(), world.random()))
        {
            let live = &self.live;
            self.streams
                .trim_empty(live.len(), |other| live.get(other).is_some());
        }
    }

    /// Whether `conn`'s device may read the live session `id` now (S1).
    pub(super) fn covered(&self, world: &World, id: &SessionId, conn: ConnId) -> bool {
        (self.live.get(id)).is_some_and(|live| covers(world, conn, &live.cwd, &live.harness))
    }

    /// Makes `conn` a watcher of the session from where it starts: what the stream keeps since,
    /// then `replay_complete` with the cursor it is now at when it asked for history, then
    /// every update to come; every question still open is put to it. In one step. A device that
    /// may not read the session (its grant may have changed since it asked) is no watcher of it.
    pub(super) fn join(
        &mut self,
        world: &mut World,
        id: &SessionId,
        conn: ConnId,
        from: &JoinFrom,
    ) {
        if !self.covered(world, id, conn) {
            return;
        }
        self.ensure_stream(world, id);
        let folder = self.live.get(id).map_or_default(|live| live.cwd.clone());
        let Some(stream) = self.streams.get(id) else {
            return;
        };
        let notes: Vec<Sent> = match from {
            JoinFrom::After { after, .. } => stream.after(*after).collect(),
            JoinFrom::Whole => stream.whole_history(),
        };
        for note in notes {
            send(world, conn, &folder, note);
        }
        let complete = match from {
            JoinFrom::After {
                replay_complete, ..
            } => *replay_complete,
            JoinFrom::Whole => true,
        };
        if complete {
            let mut meta = Map::new();
            if let Some(cursor) = stream.cursor(stream.last()) {
                meta.insert(
                    MetaKey::Cursor.as_str().to_owned(),
                    cursor.to_string().into(),
                );
            }
            if let JoinFrom::After {
                older: Some(older), ..
            } = from
            {
                meta.insert(MetaKey::History.as_str().to_owned(), older.clone());
            }
            let done = json!({
                "sessionId": id.as_str(),
                "update": { "sessionUpdate": "replay_complete" },
                "_meta": meta,
            });
            world.notify(conn, UPDATE, done);
        }
        self.watching.entry(conn).or_default().insert(id.clone());
        let Some(live) = self.live.get_mut(id) else {
            return;
        };
        if live.peers.insert(conn) {
            self.offer_asks(world, id, conn);
        }
    }

    /// Whether `conn` watches the session.
    pub(super) fn watches(&self, id: &SessionId, conn: ConnId) -> bool {
        (self.watching.get(&conn)).is_some_and(|sessions| sessions.contains(id))
    }

    /// The client stops watching: its questions are withdrawn.
    pub(super) fn leave(&mut self, world: &mut World, id: &SessionId, conn: ConnId) {
        if let Some(sessions) = self.watching.get_mut(&conn) {
            sessions.remove(id);
        }
        if let Some(live) = self.live.get_mut(id) {
            live.peers.remove(&conn);
        }
        self.withdraw_asks(world, id, conn);
    }

    /// Tells a client it did not get every update of a session, and why.
    pub(super) fn tell_gap(world: &mut World, conn: ConnId, id: &SessionId, reason: GapReason) {
        let params = json!({ "sessionId": id.as_str(), "reason": reason });
        world.notify(conn, GAP, params);
    }

    /// An update of the daemon's own (`update` only) for every watcher but `except`.
    pub(super) fn broadcast(
        &mut self,
        world: &mut World,
        id: &SessionId,
        update: Value,
        except: Option<ConnId>,
    ) {
        let mut note = Map::new();
        note.insert("sessionId".to_owned(), id.as_str().into());
        note.insert("update".to_owned(), update);
        let note = Value::Object(note);
        self.emit(world, id, note, except);
    }

    /// An update of a session for its watchers. Text that follows other text too soon waits a few
    /// milliseconds to go as one (`merge.rs`); an update that skips a client (whose own change it
    /// reports) goes at once, after what waits.
    pub(super) fn emit(
        &mut self,
        world: &mut World,
        id: &SessionId,
        note: Value,
        except: Option<ConnId>,
    ) {
        let at = world.wall_millis();
        if except.is_some() {
            self.flush(world, id);
            self.publish(world, id, note, at, except);
            return;
        }
        if !self.mergers.contains_key(id) && !super::merge::can_merge(&note) {
            self.publish(world, id, note, at, None);
            return;
        }
        let now = world.now();
        let offered = self
            .mergers
            .entry(id.clone())
            .or_default()
            .offer(note, at, now);
        for (note, at) in offered {
            self.publish(world, id, note, at, None);
        }
        self.rearm(world);
    }

    /// Sends what waits in the session's merger now: before a question, or a turn's end.
    pub(super) fn flush(&mut self, world: &mut World, id: &SessionId) {
        let now = world.now();
        let waiting = (self.mergers.get_mut(id)).map(|merger| merger.flush(now));
        for (note, at) in waiting.into_iter().flatten() {
            self.publish(world, id, note, at, None);
        }
        self.rearm(world);
    }

    /// The merge moment came: every chunk due by now goes.
    pub(super) fn merge_due(&mut self, world: &mut World) {
        let now = world.now();
        let due: Vec<SessionId> = self
            .mergers
            .iter()
            .filter(|(_, merger)| merger.due().is_some_and(|at| at <= now))
            .map(|(id, _)| id.clone())
            .collect();
        for id in due {
            self.flush(world, &id);
        }
        self.rearm(world);
    }

    /// The one merge moment armed: the earliest chunk's, or none.
    fn rearm(&mut self, world: &mut World) {
        let now = world.now();
        self.mergers.retain(|_, merger| !merger.at_rest(now));
        let next = self
            .mergers
            .values()
            .filter_map(super::merge::Merger::due)
            .min();
        let due = machine::Due::Sessions(super::Due::Merge);
        match next {
            Some(at) => world.arm(at, due),
            None => {
                world.disarm(&due);
            }
        }
    }

    fn publish(
        &mut self,
        world: &mut World,
        id: &SessionId,
        note: Value,
        at: u64,
        except: Option<ConnId>,
    ) {
        self.ensure_stream(world, id);
        let Some(note) = self.streams.push(id, note, at) else {
            return;
        };
        let Some(live) = self.live.get(id) else {
            return;
        };
        let (folder, harness) = (live.cwd.clone(), live.harness.clone());
        let peers: Vec<ConnId> = live
            .peers
            .iter()
            .copied()
            .filter(|&conn| {
                // A watcher's grant covers the session (`narrowed` leaves one it no longer does);
                // checked again here, so no update ever goes past it (S1).
                Some(conn) != except && covers(world, conn, &folder, &harness)
            })
            .collect();
        for conn in peers {
            send(world, conn, &folder, Sent::live(&note));
        }
    }
}
