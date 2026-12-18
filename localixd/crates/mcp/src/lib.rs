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
pub mod patch;
pub mod resource;
pub mod serve;
pub mod text;
pub mod tool;
pub mod version;

mod legacy;
mod modern;

pub use catalog::{Invocation, Refusal, RoutedInvocation, ToolSet};
pub use error::RpcError;
pub use message::{Incoming, Request, Unreadable, from_value, read};
pub use resource::{
    MCP_APP_MIME, NoResources, Reading, Resource, ResourceContent, ResourceError, ResourceTemplate,
    Resources, TERMINAL_APP_URI, UI_EXTENSION_ID, terminal_app_content, terminal_app_resource,
    ui_extension,
};
pub use serve::{Answer, Body, Notify, Server, ServerInfo};
pub use tool::{
    Calling, Content, Effect, Progress, Tool, ToolCall, ToolResult, ToolUi, Tools, UnknownTool,
};
pub use version::Era;
