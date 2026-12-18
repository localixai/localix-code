//! MCP resources and MCP Apps (`io.modelcontextprotocol/ui`, 2026-01-26) definitions, sans I/O
//! (AGENTS.md R2, P1).

use std::future::Future;
use std::pin::Pin;

use serde_json::{Value, json};

/// Extension identifier for MCP Apps (`SEP-1865`, 2026-01-26).
pub const UI_EXTENSION_ID: &str = "io.modelcontextprotocol/ui";
/// MIME type for HTML MCP App resources.
pub const MCP_APP_MIME: &str = "text/html;profile=mcp-app";
/// URI of the built-in Localix Terminal MCP App view.
pub const TERMINAL_APP_URI: &str = "ui://localix/terminal";

/// Embedded HTML5 document for the `ui://localix/terminal` MCP App.
const TERMINAL_APP_HTML: &str = include_str!("../data/terminal-app.html");

/// Extension settings advertised under `capabilities.extensions["io.modelcontextprotocol/ui"]`.
#[must_use]
pub fn ui_extension() -> (&'static str, Value) {
    (UI_EXTENSION_ID, json!({ "mimeTypes": [MCP_APP_MIME] }))
}

/// One direct resource returned by `resources/list`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Resource {
    /// Resource URI (e.g. `ui://localix/terminal`).
    pub uri: String,
    /// Human-readable resource name.
    pub name: String,
    /// What this resource contains.
    pub description: String,
    /// Content MIME type.
    pub mime_type: String,
    /// Optional `_meta` payload (e.g. MCP App UI hints).
    pub meta: Option<Value>,
}

impl Resource {
    /// Serializes the resource for `resources/list`.
    #[must_use]
    pub fn to_json(&self) -> Value {
        let mut obj = serde_json::Map::new();
        obj.insert("uri".to_owned(), Value::String(self.uri.clone()));
        obj.insert("name".to_owned(), Value::String(self.name.clone()));
        obj.insert(
            "description".to_owned(),
            Value::String(self.description.clone()),
        );
        obj.insert("mimeType".to_owned(), Value::String(self.mime_type.clone()));
        if let Some(meta) = &self.meta {
            obj.insert("_meta".to_owned(), meta.clone());
        }
        Value::Object(obj)
    }
}

/// One URI template returned by `resources/templates/list`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ResourceTemplate {
    /// RFC 6570 URI template (e.g. `localix://file/{path}`).
    pub uri_template: String,
    /// Human-readable template name.
    pub name: String,
    /// What matching URIs return.
    pub description: String,
    /// Optional MIME type of matched resources.
    pub mime_type: Option<String>,
}

impl ResourceTemplate {
    /// Serializes the template for `resources/templates/list`.
    #[must_use]
    pub fn to_json(&self) -> Value {
        let mut obj = serde_json::Map::new();
        obj.insert(
            "uriTemplate".to_owned(),
            Value::String(self.uri_template.clone()),
        );
        obj.insert("name".to_owned(), Value::String(self.name.clone()));
        obj.insert(
            "description".to_owned(),
            Value::String(self.description.clone()),
        );
        if let Some(mime) = &self.mime_type {
            obj.insert("mimeType".to_owned(), Value::String(mime.clone()));
        }
        Value::Object(obj)
    }
}

/// One text resource content block returned inside `resources/read`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ResourceContent {
    /// Matching resource URI.
    pub uri: String,
    /// Content MIME type.
    pub mime_type: String,
    /// UTF-8 text payload.
    pub text: String,
    /// Optional `_meta` payload (e.g. MCP App CSP / border preferences).
    pub meta: Option<Value>,
}

impl ResourceContent {
    /// Serializes the content item for `resources/read`.
    #[must_use]
    pub fn to_json(&self) -> Value {
        let mut obj = serde_json::Map::new();
        obj.insert("uri".to_owned(), Value::String(self.uri.clone()));
        obj.insert("mimeType".to_owned(), Value::String(self.mime_type.clone()));
        obj.insert("text".to_owned(), Value::String(self.text.clone()));
        if let Some(meta) = &self.meta {
            obj.insert("_meta".to_owned(), meta.clone());
        }
        Value::Object(obj)
    }
}

/// Failure reading a resource URI.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ResourceError {
    /// The URI does not name a known resource.
    NotFound(String),
    /// The resource exists but could not be read.
    Failed(String),
}

/// An in-flight resource read.
pub type Reading<'a> =
    Pin<Box<dyn Future<Output = Result<ResourceContent, ResourceError>> + Send + 'a>>;

/// Provider of MCP resources and templates.
pub trait Resources: Send + Sync {
    /// Direct resources returned by `resources/list`.
    fn list(&self) -> Vec<Resource> {
        Vec::new()
    }

    /// Resource URI templates returned by `resources/templates/list`.
    fn templates(&self) -> Vec<ResourceTemplate> {
        Vec::new()
    }

    /// Reads the resource at `uri`.
    fn read(&self, uri: String) -> Reading<'_>;
}

/// Empty resource provider for servers that expose only tools.
#[derive(Clone, Copy, Debug, Default)]
pub struct NoResources;

impl Resources for NoResources {
    fn read(&self, uri: String) -> Reading<'_> {
        Box::pin(async move { Err(ResourceError::NotFound(uri)) })
    }
}

/// Direct resource declaration for the built-in `ui://localix/terminal` MCP App.
#[must_use]
pub fn terminal_app_resource() -> Resource {
    Resource {
        uri: TERMINAL_APP_URI.to_owned(),
        name: "localix_terminal".to_owned(),
        description: "Interactive terminal view for Localix shell and PTY tool results.".to_owned(),
        mime_type: MCP_APP_MIME.to_owned(),
        meta: Some(json!({ "ui": { "prefersBorder": true } })),
    }
}

/// Full HTML content and restrictive default CSP metadata for `ui://localix/terminal`.
#[must_use]
pub fn terminal_app_content() -> ResourceContent {
    ResourceContent {
        uri: TERMINAL_APP_URI.to_owned(),
        mime_type: MCP_APP_MIME.to_owned(),
        text: TERMINAL_APP_HTML.to_owned(),
        meta: Some(json!({
            "ui": {
                "csp": {},
                "prefersBorder": true,
            }
        })),
    }
}
