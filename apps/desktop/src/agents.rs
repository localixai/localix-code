//! What the app knows of the person's own setup for the agents of its chats: their login
//! shell's PATH (`shell.rs`), which localixd is looked for on. It reads and writes nothing of
//! theirs.

mod shell;

pub(crate) use shell::login_path;
