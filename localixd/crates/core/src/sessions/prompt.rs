//! A prompt on its way to a session's agent, and who hears what became of it: the client that sent
//! it by `session/prompt`, or the session's queue (`queued.rs`). Both go the one way (`turns.rs`).

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::acp::{Error, PromptRequest};
use localixd_contracts::ids::SessionId;
use serde_json::Value;

use super::Event;
use super::event::Prompted;
use super::live::Work;
use crate::World;
use crate::machine::{self, Caller};

/// Why a prompt was not taken, by who said so: an error's number alone does not tell, since an agent
/// may answer with any the daemon uses for its own.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Untaken {
    /// The daemon: its device may send it no more.
    NotAllowed(Error),
    /// The daemon: the session was stopped before its agent was given it.
    Halted(Error),
    /// The agent, or whatever kept it from the agent. `sure` is that the agent does not have it.
    Refused { error: Error, sure: bool },
}

impl From<Error> for Untaken {
    /// An error met before the agent was given it.
    fn from(error: Error) -> Self {
        Self::Refused { error, sure: true }
    }
}

impl Untaken {
    /// The error a client is answered with.
    pub(super) const fn error(&self) -> &Error {
        match self {
            Self::NotAllowed(error) | Self::Halted(error) | Self::Refused { error, .. } => error,
        }
    }
}

/// Who a prompt is put for, and so who is told what became of it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum By {
    /// A client, by its `session/prompt`.
    Client(Caller),
    /// The session's queue.
    Queue,
}

impl By {
    /// The client that waits for its answer, when one does.
    pub(crate) const fn client(self) -> Option<Caller> {
        match self {
            Self::Client(from) => Some(from),
            Self::Queue => None,
        }
    }

    /// Tells who it is for what became of the prompt `key`, and the queue whoever it is for: a
    /// client's was in its way.
    pub(super) fn tell(
        self,
        world: &mut World,
        (session, key): (&SessionId, &str),
        result: Result<Value, Untaken>,
    ) {
        if let Self::Client(from) = self {
            let answer = result.clone().map_err(|why| why.error().clone());
            world.answer(from.conn, from.req, answer);
        }
        let outcome = match result {
            Ok(_) => Prompted::Taken,
            Err(Untaken::NotAllowed(_)) => Prompted::NotAllowed,
            Err(Untaken::Halted(_)) => Prompted::Halted,
            Err(Untaken::Refused { error, sure }) => Prompted::Refused { error, sure },
        };
        world.emit(machine::Event::Sessions(Event::Prompted {
            session: session.clone(),
            key: key.to_owned(),
            outcome,
        }));
    }
}

/// A prompt on its way to its session's agent.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Prompt {
    /// Who it is for.
    pub(crate) by: By,
    /// Its params as sent.
    pub(crate) raw: Value,
    /// Its resend key, if it has one.
    pub(crate) key: Option<String>,
    /// What its device may do now.
    pub(crate) grant: Option<DeviceGrant>,
}

impl Prompt {
    /// A client's `session/prompt`, its params `raw` as sent.
    pub(super) fn of(world: &World, from: Caller, request: &PromptRequest, raw: Value) -> Self {
        let key = request.idempotency_key.as_ref();
        Self {
            by: By::Client(from),
            raw,
            key: key.map(|key| key.as_str().to_owned()),
            grant: super::narrowed::grant_of(world, from.conn),
        }
    }
}

/// Whether `work` is a prompt of the session's queue.
pub(super) fn is_queued(work: &Work) -> bool {
    matches!(work, Work::Prompt(Prompt { by: By::Queue, .. }))
}
