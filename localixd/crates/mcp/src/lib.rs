//! The Model Context Protocol and computer tools catalog for `localixd`, sans I/O (AGENTS.md R2,
//! P1). Supports both the stateless per-request modern revision (`2026-07-28`) and the legacy
//! `initialize`-based revisions (`2025-11-25` back to `2024-11-05`). A transport hands one JSON
//! message in and writes what comes back.

pub mod catalog;
pub mod edit;
pub mod error;
pub mod instructions;
pub mod message;
pub mod output;
pub mod serve;
pub mod text;
pub mod tool;
pub mod version;

mod legacy;
mod modern;

pub use catalog::{Invocation, Refusal, RoutedInvocation, ToolSet};
pub use error::RpcError;
pub use message::{Incoming, Request, Unreadable, from_value, read};
pub use serve::{Answer, Body, Notify, Server, ServerInfo};
pub use tool::{
    Calling, Content, Effect, Progress, Tool, ToolCall, ToolResult, Tools, UnknownTool,
};
pub use version::Era;
