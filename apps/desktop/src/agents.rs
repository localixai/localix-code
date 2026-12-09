//! What the app knows of the person's own setup for their coding agents, which the window looks
//! for agents by (`browser/agents.rs`): their login shell's PATH (`shell.rs`). It reads and
//! writes nothing of theirs.

mod shell;

pub(crate) use shell::login_path;
