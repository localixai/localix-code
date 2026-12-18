//! MCP tools: definitions as `tools/list` shows them, calls, results and the provider trait.

use std::future::Future;
use std::pin::Pin;

use serde_json::{Map, Value, json};

/// A tool's definition.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Tool {
    /// The name a call uses: `A-Z a-z 0-9 _ - .`, at most 128 characters.
    pub name: &'static str,
    /// The name a person reads.
    pub title: &'static str,
    /// What the tool does, for the model.
    pub description: &'static str,
    /// The JSON Schema (2020-12) of its arguments, `type: "object"` at the root.
    pub input_schema: Value,
    /// What calling it does to the computer.
    pub effect: Effect,
    /// Whether it reaches beyond the computer itself.
    pub open_world: bool,
}

/// What a tool does to where it runs: the hints a client shows a person before a call.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Effect {
    /// It leaves everything as it found it.
    Reads,
    /// It may destroy what was there, and a second identical call changes nothing more.
    Replaces,
    /// It may destroy what was there, and every call may change more.
    Changes,
}

impl Tool {
    /// The definition as `tools/list` lists it.
    #[must_use]
    pub fn to_json(&self) -> Value {
        json!({
            "name": self.name,
            "title": self.title,
            "description": self.description,
            "inputSchema": self.input_schema,
            "annotations": {
                "title": self.title,
                "readOnlyHint": self.effect == Effect::Reads,
                "destructiveHint": self.effect != Effect::Reads,
                "idempotentHint": self.effect != Effect::Changes,
                "openWorldHint": self.open_world,
            },
        })
    }
}

/// A call of one tool.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ToolCall {
    /// The tool's name.
    pub name: String,
    /// Its arguments.
    pub arguments: Map<String, Value>,
}

/// One block of a tool's result.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Content {
    /// Text.
    Text(String),
    /// An image: its base64 bytes and MIME type.
    Image {
        /// The bytes, base64.
        data: String,
        /// The MIME type.
        mime_type: String,
    },
}

impl Content {
    /// The block as a result carries it.
    #[must_use]
    pub fn to_json(&self) -> Value {
        match self {
            Self::Text(text) => json!({ "type": "text", "text": text }),
            Self::Image { data, mime_type } => {
                json!({ "type": "image", "data": data, "mimeType": mime_type })
            }
        }
    }
}

/// What a tool answered. A tool's own failure is a result with `is_error`, so the model reads it
/// and corrects itself; only a call that names no tool is a protocol error.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ToolResult {
    /// The result's blocks.
    pub content: Vec<Content>,
    /// Whether the tool failed.
    pub is_error: bool,
}

impl ToolResult {
    /// A successful result of one text block.
    #[must_use]
    pub fn text(text: impl Into<String>) -> Self {
        Self {
            content: vec![Content::Text(text.into())],
            is_error: false,
        }
    }

    /// A failed result saying why.
    #[must_use]
    pub fn error(text: impl Into<String>) -> Self {
        Self {
            content: vec![Content::Text(text.into())],
            is_error: true,
        }
    }

    /// The members of a `tools/call` result.
    #[must_use]
    pub fn to_json(&self) -> Map<String, Value> {
        let content: Vec<Value> = self.content.iter().map(Content::to_json).collect();
        let mut out = Map::new();
        out.insert("content".to_owned(), Value::Array(content));
        out.insert("isError".to_owned(), Value::Bool(self.is_error));
        out
    }
}

/// The call names a tool the provider does not have.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct UnknownTool;

/// Where a running tool reports that it is still at work: a line a person may read.
pub type Progress<'a> = dyn Fn(&str) + Send + Sync + 'a;

/// A tool call under way.
pub type Calling<'a> = Pin<Box<dyn Future<Output = Result<ToolResult, UnknownTool>> + Send + 'a>>;

/// A provider of tools.
pub trait Tools: Send + Sync {
    /// The tools, in the same order every time.
    fn list(&self) -> Vec<Tool>;

    /// Runs `call`, reporting through `progress` when the caller asked for it. Dropping the future
    /// cancels the call.
    fn call<'a>(&'a self, call: ToolCall, progress: Option<&'a Progress<'a>>) -> Calling<'a>;
}
