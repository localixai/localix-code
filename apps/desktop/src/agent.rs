//! The agent's way into the window: what a coding agent in the app's chat is served to control
//! it, an MCP server on the loopback. The protocol (`protocol.rs`, in both of its eras,
//! `era.rs`) has no I/O and knows no tool: the tools are a port (`Toolbox`) that the server
//! implements over the desk. A chat session holds a grant (`grants.rs`), its token sent with
//! each request through the door (`http.rs`). It uses nothing of the crate.

pub mod era;
mod grants;
mod http;
mod protocol;

pub use grants::{Grant, Grants};
pub use http::{Door, open};
pub use protocol::{Output, Tool, Toolbox, answer};
