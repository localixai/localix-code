//! Who waits for which reply of the core: each connection's call is kept here, by its number,
//! until the core's `Effect::Mcp` for it comes. One task owns the waits and hears both sides over
//! one bounded channel (P2), so a wait is always kept before its reply arrives: the connection
//! sends its wait before the core hears of its call.

use std::collections::BTreeMap;

use localixd_core::{McpCallId, McpReply};
use tokio::sync::{mpsc, oneshot};
use tokio::task::JoinSet;

/// How many waits and replies may queue for the keeper; a sender past it waits (S6).
const QUEUE: usize = 64;

/// What the keeper hears.
#[derive(Debug)]
pub(super) enum Keep {
    /// A connection waits for the core's reply to its call.
    Wait(McpCallId, oneshot::Sender<McpReply>),
    /// The core's reply to a call.
    Reply(McpCallId, McpReply),
    /// A connection gave up waiting (timed out or mailbox closed): drop its waiter entry.
    Drop(McpCallId),
}

/// Where the core's replies are carried to the connections that wait for them.
#[derive(Debug, Clone)]
pub(crate) struct McpLink {
    keeping: mpsc::Sender<Keep>,
}

impl McpLink {
    /// Carries the core's `reply` to the call `id`; one whose connection is gone is dropped.
    pub(crate) async fn reply(&self, id: McpCallId, reply: McpReply) {
        drop(self.keeping.send(Keep::Reply(id, reply)).await);
    }
}

/// Starts the keeper in `tasks`: the link the adapters reply through, and where connections
/// say they wait.
pub(super) fn start(tasks: &mut JoinSet<()>) -> (McpLink, mpsc::Sender<Keep>) {
    let (keeping, heard) = mpsc::channel(QUEUE);
    tasks.spawn(keep(heard));
    (
        McpLink {
            keeping: keeping.clone(),
        },
        keeping,
    )
}

/// The keeper: as many waits as connections are served at once, each gone with its reply.
async fn keep(mut heard: mpsc::Receiver<Keep>) {
    let mut waiting = BTreeMap::new();
    while let Some(keep) = heard.recv().await {
        match keep {
            Keep::Wait(id, told) => {
                waiting.insert(id, told);
            }
            Keep::Reply(id, reply) => {
                if let Some(told) = waiting.remove(&id) {
                    drop(told.send(reply));
                }
            }
            Keep::Drop(id) => {
                waiting.remove(&id);
            }
        }
    }
}
