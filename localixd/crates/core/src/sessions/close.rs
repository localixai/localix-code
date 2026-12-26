//! The last watcher leaving: its turn cancelled when its device may cancel (D6), else it goes on;
//! an idle session held open in its harness when its files are followed, within the count, else
//! closed there.

use localixd_contracts::access::Capability;
use localixd_contracts::acp::Error;
use localixd_contracts::ids::SessionId;
use serde_json::json;

use super::Sessions;
use super::let_go::LetGo;
use super::system::discard;
use crate::World;
use crate::machine::Caller;

impl Sessions {
    /// The client stops watching. The last one to: its turn is cancelled when its device may
    /// cancel (D6), else it goes on; an idle one is held open, or closed in its harness.
    pub(super) fn close(&mut self, world: &mut World, from: Caller, id: &SessionId) {
        self.closed.entry(from.conn).or_default().insert(id.clone());
        if self.live.get(id).is_none() {
            return world.answer(from.conn, from.req, Ok(json!({})));
        }
        self.leave(world, id, from.conn);
        if self.live.owned_by(from.conn).contains(id) {
            discard(self, world, id);
            return world.answer(from.conn, from.req, Ok(json!({})));
        }
        let Some(live) = self.live.get(id) else {
            return;
        };
        if !live.peers.is_empty() || live.busy() || live.opening || !live.asks.is_empty() {
            let may_cancel = (world.peers().get(from.conn))
                .is_some_and(|peer| peer.may(Capability::SessionsCancel));
            if live.peers.is_empty() && live.running && may_cancel {
                super::cancelled::stopped(self, world, id);
            }
            return world.answer(from.conn, from.req, Ok(json!({})));
        }
        self.left(world, id, Some(from));
    }

    /// The last watcher left an idle session: held when its harness's files are followed, else
    /// closed there.
    pub(super) fn left(&mut self, world: &mut World, id: &SessionId, from: Option<Caller>) {
        let Some(live) = self.live.get(id) else {
            return;
        };
        let harness = live.harness.clone();
        if live.owner.is_some() {
            discard(self, world, id);
            if let Some(from) = from {
                world.answer(from.conn, from.req, Ok(json!({})));
            }
            return;
        }
        if self.follows.contains(&harness) {
            self.held.used(id, &harness);
            self.trim(world, &harness);
            if let Some(from) = from {
                world.answer(from.conn, from.req, Ok(json!({})));
            }
            return;
        }
        self.close_there(world, id, from);
    }

    /// A turn ended or a session was left: past the bound, the least recently used are closed.
    pub(super) fn settled(&mut self, world: &mut World, id: &SessionId) {
        let Some(live) = self.live.get(id) else {
            return;
        };
        if live.peers.is_empty() && self.follows.contains(&live.harness) {
            let harness = live.harness.clone();
            self.trim(world, &harness);
        }
    }

    fn trim(&mut self, world: &mut World, harness: &localixd_contracts::ids::HarnessId) {
        let live = &self.live;
        let closing = self.held.trim(harness, |id| {
            live.get(id).is_some_and(super::live::Live::unneeded)
        });
        for id in closing {
            self.close_there(world, &id, None);
        }
    }

    /// Closes a session in its harness and stops serving it; its stream stays.
    pub(super) fn close_there(&mut self, world: &mut World, id: &SessionId, from: Option<Caller>) {
        self.disarm_open(world, id);
        self.held.forget(id);
        self.mergers.remove(id);
        let Some(mut live) = self.live.remove(id) else {
            return;
        };
        self.keep_said(id, &live);
        self.fail_queued(world, id, &mut live);
        if live.open {
            let close = LetGo::Close {
                harness: live.harness,
                theirs: live.harness_session,
                from,
            };
            return self.close_in_harness(world, id, close);
        }
        if let Some(from) = from {
            world.answer(from.conn, from.req, Ok(json!({})));
        }
    }

    /// Answers any queued opening/prompt waiters left on a removed live session so no client
    /// request or duplicate prompt waiter is ever dropped unanswered (D3, LXD-047).
    pub(super) fn fail_queued(
        &mut self,
        world: &mut World,
        id: &SessionId,
        live: &mut super::live::Live,
    ) {
        while let Some(work) = live.queue.pop_front() {
            let error = Error::session_not_found(id.as_str().to_owned());
            self.fail_work(world, id, &work, error);
        }
    }
}
