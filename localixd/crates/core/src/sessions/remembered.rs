//! A chat the daemon remembers opens at once. A session's harness lets it go long before the
//! daemon forgets it: its process is stopped once nobody used it for a while, and past the held
//! bound the session is closed in it. Its history is still in memory whole, and its file tells
//! whether that is all of it (`outside.rs`): while the file is as the daemon's own work left it,
//! a client is answered from memory, and the harness, which takes seconds to start its program
//! and read the session back, opens it behind the client ([`Work::Behind`]), asked for no
//! history. A prompt sent meanwhile waits for that opening alone. What the harness then says of
//! the session's options and commands otherwise than the client was told goes to its watchers.

use localixd_contracts::acp::Error;
use localixd_contracts::ids::SessionId;
use serde_json::{Value, json};

use super::Sessions;
use super::live::{Live, Work};
use super::stream::Stream;
use crate::effect::{Level, Log};
use crate::{ConnId, World};

/// What a session's harness last said of it, kept past its closing there.
#[derive(Debug, Clone, Default, PartialEq)]
pub(super) struct Said {
    options: Vec<Value>,
    commands: Option<Value>,
}

impl Sessions {
    /// Whether an idle session its harness has not open is known: the newest of it in memory
    /// with nothing missing up to its end, and a print of its file to compare. Whether the file is still that one is asked at
    /// use (`to_check`).
    pub(super) fn remembers(&self, id: &SessionId) -> bool {
        let known = |live: &Live| {
            live.kept && !live.open && !live.busy() && self.follows.contains(&live.harness)
        };
        self.live.get(id).is_some_and(known) && self.held_here(id) && self.printed_file(id)
    }

    /// Whether it is remembered and its file was found unchanged in this step: it is opened from
    /// memory.
    pub(super) fn remembered(&self, world: &World, id: &SessionId) -> bool {
        self.remembers(id) && self.just_checked(id, world.now())
    }

    /// Whether the newest of its history is in memory, up to now, as much as a replay would keep.
    pub(super) fn held_here(&self, id: &SessionId) -> bool {
        self.streams.get(id).is_some_and(Stream::newest)
    }

    /// A session answered from memory is opened in its harness, as its client asked it to be.
    pub(super) fn open_behind(
        &mut self,
        world: &mut World,
        id: &SessionId,
        (cwd, mcp): (String, Value),
    ) {
        let told = self.state_of(world, id);
        self.reopen(world, id, Work::Behind { cwd, mcp, told }, false);
    }

    /// The harness has it open now: what it says otherwise than its clients were `told` is told.
    /// Whether nobody watches it any more, so it is to be let go as any idle one.
    pub(super) fn opened_behind(
        &mut self,
        world: &mut World,
        id: &SessionId,
        told: &Value,
    ) -> bool {
        tell_otherwise(self, world, id, told);
        self.live.get(id).is_some_and(|live| live.peers.is_empty())
    }

    /// It could not be opened: nobody waits for that, and what is asked of it next tries again
    /// and is answered why.
    pub(super) fn not_opened_behind(&self, world: &mut World, id: &SessionId, error: &Error) {
        let harness = self
            .live
            .get(id)
            .map_or_default(|live| live.harness.as_str().to_owned());
        world.log(
            Log::new(Level::Info, "session.not_opened_behind")
                .with("harness", harness)
                .with("session", id.as_str())
                .with("code", i32::from(error.code)),
        );
    }

    /// A session no longer served: what its harness said of it stays with what is known of its
    /// file.
    pub(super) fn keep_said(&mut self, id: &SessionId, live: &Live) {
        if let Some(seen) = self.seen.get_mut(id) {
            seen.said = Said {
                options: live.options.clone(),
                commands: live.commands.clone(),
            };
        }
    }

    /// A session served again: what its harness last said of it, while its file is known.
    pub(super) fn recall_said(&self, id: &SessionId, live: &mut Live) {
        if let Some(seen) = self.seen.get(id) {
            live.options.clone_from(&seen.said.options);
            live.commands.clone_from(&seen.said.commands);
        }
    }
}

/// Every watcher hears the options and the commands that are other than they were `told`.
pub(super) fn tell_otherwise(
    sessions: &mut Sessions,
    world: &mut World,
    id: &SessionId,
    told: &Value,
) {
    let state = sessions.state_of(world, id);
    if state["configOptions"] != told["configOptions"] {
        sessions.tell_options(world, id, None::<ConnId>);
    }
    if let Some(commands) = (state.get("availableCommands"))
        .filter(|commands| told.get("availableCommands") != Some(commands))
    {
        let update = json!({
            "sessionUpdate": "available_commands_update",
            "availableCommands": commands,
        });
        sessions.broadcast(world, id, update, None);
    }
}
