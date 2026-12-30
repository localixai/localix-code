//! What speaking in place of typing needs (S1). A voice's words become a prompt, so who may begin
//! one is who may write to an agent, and so is who says which languages are spoken here; bringing
//! and deleting a pack is bringing a program and its files, as adding an agent is. A voice is its
//! connection's alone, which the family holds: its end needs nothing more. A text is said to who may write to an
//! agent, since it is the agent that answers them. That the machine's own
//! microphone is only for a client on this machine is the family's to refuse: a device elsewhere
//! would hear a room its person is not in.

use super::{MethodAccess, Target, needs};
use crate::access::Capability::{DaemonUpdate, SessionsPrompt};

/// What each method of speaking's needs.
pub(super) const VOICE: &[(&str, MethodAccess)] = &[
    (
        "_ai.localix/voice/read",
        MethodAccess::Free("which languages may be spoken here; nobody's words"),
    ),
    (
        "_ai.localix/voice/add",
        needs(DaemonUpdate, Target::Nothing),
    ),
    (
        "_ai.localix/voice/remove",
        needs(DaemonUpdate, Target::Nothing),
    ),
    (
        "_ai.localix/voice/languages",
        needs(SessionsPrompt, Target::Nothing),
    ),
    (
        "_ai.localix/voice/start",
        needs(SessionsPrompt, Target::Nothing),
    ),
    (
        "_ai.localix/voice/finish",
        MethodAccess::Free("only a voice this connection began"),
    ),
    (
        "_ai.localix/voice/cancel",
        MethodAccess::Free("only a voice this connection began"),
    ),
    (
        "_ai.localix/voice/speech",
        needs(DaemonUpdate, Target::Nothing),
    ),
    (
        "_ai.localix/voice/say",
        needs(SessionsPrompt, Target::Nothing),
    ),
];
