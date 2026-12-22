//! Shared MCP tool executor backed by ACP JSON-RPC connections to `localixd serve` computers.
//!
//! Used by both `localixd mcp` (stdio over local socket and relay) and `code-mcp` (remote
//! Streamable HTTP over the Localix relay with end-to-end Noise encryption).

mod answer;
pub mod client;
mod dispatch;
mod files;
mod instructions;
mod jobs;
mod patch;
mod patches;
mod paths;
pub mod pool;
mod resources;
#[cfg(test)]
mod rig;
mod shell;
mod terminals;
#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing, reason = "test code")]
mod testing;
mod workspace;

pub use client::{ClientHandle, RpcCallError};
pub use dispatch::DaemonTools;
pub use patches::Patches;
pub use pool::{ComputerPool, PoolFuture, RemoteCache, Target};
pub use workspace::resolve_initial_dir;
