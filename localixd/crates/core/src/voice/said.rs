//! What speaking says to clients: where it stands, whole at every change, to the connections that
//! read it; and why a call is not done.

use localixd_contracts::acp::Error;
use localixd_contracts::ext::notifications::{Notify as _, VoiceChangedNote};
use localixd_contracts::ext::voice::VoiceState;
use serde_json::json;

use super::shelf::Unknown;
use super::{Voice, ask};
use crate::World;
use crate::io::VoiceCall;
use crate::machine::Caller;

/// `-32600` with why, in words a person may read.
pub(super) fn refused(why: &str) -> Error {
    Error::invalid_request().data(json!({ "reason": why }))
}

/// `-32602` with what is not here.
fn unknown(what: Unknown) -> Error {
    Error::invalid_params().data(json!({ "reason": match what {
        Unknown::Pack => "there is no such pack",
        Unknown::Language => "a language no pack here has",
    } }))
}

impl Voice {
    fn state(&self) -> VoiceState {
        VoiceState {
            engine: self.shelf.shared().into(),
            packs: self.shelf.packs(),
            languages: self.shelf.languages().to_vec(),
            microphone: self.microphone && self.shelf.supported(),
            speech: self.shelf.speech(),
            hears: self.shelf.hears().cloned(),
            meta: None,
        }
    }

    /// Tells where it stands to every connection that read it.
    pub(super) fn tell(&self, world: &mut World) {
        let readers = self.readers.iter().copied();
        world.tell(readers, VoiceChangedNote::NAME, &self.state());
    }

    /// Answers with where it stands; the connection is told every change from now on.
    pub(super) fn answer(&mut self, world: &mut World, from: Caller) {
        self.readers.insert(from.conn);
        world.answer_with(from.conn, from.req, &self.state());
    }

    /// Has the shell do what a call came to and answers it, everyone told first; or says why not.
    pub(super) fn changed(
        &mut self,
        world: &mut World,
        from: Caller,
        done: Result<Vec<VoiceCall>, Unknown>,
    ) {
        match done {
            Ok(calls) => {
                if !calls.is_empty() {
                    ask(world, calls);
                    self.tell(world);
                }
                self.answer(world, from);
            }
            Err(what) => world.answer(from.conn, from.req, Err(unknown(what))),
        }
    }
}
