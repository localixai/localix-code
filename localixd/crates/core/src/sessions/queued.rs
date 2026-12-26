//! What the sessions do for their queues (`crate::queue`): a prompt of one goes to the agent as a
//! client's `session/prompt` does, by the same way, with nobody waiting for its answer but the
//! queue; the turn is stopped for one sent now; and every watcher is told the queue after a change.
//! What the queue last said stays here, so a client that opens the session is given it in the
//! answer (`ai.localix/queue`).

use std::collections::BTreeMap;

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::acp::Error;
use localixd_contracts::ext::notifications::{Notify, QueueChangedNote};
use localixd_contracts::ext::queue::{PromptKey, Queue, QueueChanged};
use localixd_contracts::ids::SessionId;
use localixd_contracts::meta::MetaKey;
use serde_json::{Value, json};

use super::Sessions;
use super::live::{Live, Work};
use super::prompt::{By, Prompt, Untaken, is_queued};
use crate::{World, queue};

/// Each session's queue as it was last told.
#[derive(Debug, Default)]
pub(super) struct Queued {
    told: BTreeMap<SessionId, Value>,
}

impl Queued {
    /// Puts the session's queue in the `_meta` of the answer that opens it, when prompts wait.
    pub(super) fn say(&self, id: &SessionId, state: &mut Value) {
        if let Some(queue) = self.told.get(id) {
            state["_meta"][MetaKey::Queue.as_str()] = queue.clone();
        }
    }
}

/// What a session's queue said.
pub(super) fn heard(sessions: &mut Sessions, world: &mut World, event: &queue::Event) {
    match event {
        queue::Event::Go {
            session,
            key,
            prompt,
            grant,
        } => go(sessions, world, (session, key), prompt, grant.clone()),
        queue::Event::Stop(session) => stop(sessions, world, session),
        queue::Event::Changed { session, queue } => changed(sessions, world, session, queue),
    }
}

/// The queue's prompt goes to the session's agent, with its key as a client's would.
fn go(
    sessions: &mut Sessions,
    world: &mut World,
    (session, key): (&SessionId, &PromptKey),
    prompt: &Value,
    grant: Option<DeviceGrant>,
) {
    if let Some(live) = sessions.live.get_mut(session) {
        live.halted = false;
    }
    let raw = json!({ "sessionId": session.as_str(), "prompt": prompt, "idempotencyKey": key });
    let prompt = Prompt {
        by: By::Queue,
        raw,
        key: Some(key.as_str().to_owned()),
        grant,
    };
    sessions.prompt(world, session, prompt);
}

/// The session's work is stopped: its turn, or a prompt of its queue its agent was not given yet
/// (the session still opens there), which goes back.
pub(super) fn stop(sessions: &mut Sessions, world: &mut World, session: &SessionId) {
    if let Some(live) = sessions.live.get_mut(session) {
        live.halted = !live.turning();
    }
    sessions.cancel(world, session);
}

/// Why the prompt `work` is not given to its agent though the session is open: one of the queue, stopped
/// before; or any of an application's own dialog that nobody watches now, as nobody would see what its
/// agent asks (`system::unwatched`).
pub(super) fn halted(world: &World, live: &Live, id: &SessionId, work: &Work) -> Option<Untaken> {
    let unseen = live.peers.is_empty() && world.asides.contains(id);
    (unseen || live.halted && is_queued(work)).then(|| {
        let why = "stopped before the agent was given it".to_owned();
        Untaken::Halted(Error::new(-32800, why))
    })
}

/// Every watcher that may read the session is told its queue.
fn changed(sessions: &mut Sessions, world: &mut World, session: &SessionId, queue: &Queue) {
    let told = &mut sessions.queued.told;
    if queue.prompts.is_empty() {
        told.remove(session);
    } else if let Ok(queue) = serde_json::to_value(queue) {
        told.insert(session.clone(), queue);
    }
    let watchers = sessions.watchers(session);
    let hearing: Vec<_> = (watchers.into_iter())
        .filter(|conn| sessions.covered(world, session, *conn))
        .collect();
    let note = QueueChanged {
        session_id: session.clone(),
        queue: queue.clone(),
    };
    world.tell(hearing, QueueChangedNote::NAME, &note);
}
