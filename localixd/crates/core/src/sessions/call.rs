//! What the sessions are sent, read once at the edge: a client's requests and its `session/cancel`,
//! a harness's permission requests and its `session/update`s. Each request is parsed into its ACP
//! v2 type (D3), and the params are kept as they came beside it, so what goes on to a harness is
//! the client's own, less what the daemon changes (the session id).

use std::path::PathBuf;

use localixd_contracts::acp::{
    AbsolutePath, CancelSessionNotification, CancelTerminalRequest, CancelToolCallRequest,
    CloseSessionRequest, CompleteElicitationNotification, CreateElicitationRequest,
    DeleteSessionRequest, Error, NewSessionRequest, PromptRequest, RequestPermissionRequest,
    ResumeSessionRequest, SessionOptionsRequest, SetSessionConfigOptionRequest,
};
use localixd_contracts::ext::browser::{BrowserCallParams, BrowserServeParams};
use localixd_contracts::ext::sessions::{SessionHistoryParams, SessionStepParams};
use serde::Deserialize;
use serde_json::Value;

use crate::access::touches::{Touched, Touches};
use crate::route::{Family, Parsed, params, params_ref};

/// A client's request about sessions.
#[derive(Debug, PartialEq)]
pub enum Call {
    /// `session/new`.
    New(Box<NewSessionRequest>),
    /// `session/resume`: opening a session, from where the client is.
    Resume(Box<ResumeSessionRequest>),
    /// `session/prompt`, with the params as sent.
    Prompt(Box<PromptRequest>, Value),
    /// `session/close`: the client stops watching.
    Close(CloseSessionRequest),
    /// `session/set_config_option`, with the params as sent.
    Configure(Box<SetSessionConfigOptionRequest>, Value),
    /// `session/delete`.
    Delete(DeleteSessionRequest),
    /// `_ai.localix/session/history`: a page of the kept history.
    History(Box<SessionHistoryParams>),
    /// `_ai.localix/session/step`: one step of it whole.
    Step(Box<SessionStepParams>),
    /// `session/options`: what a new session would start with, or what one has.
    Options(Box<SessionOptionsRequest>),
    /// `tool_call/cancel`, with the params as sent: passed to the session's harness.
    CancelTool(Box<CancelToolCallRequest>, Value),
    /// `terminal/cancel`, with the params as sent: passed to the session's harness.
    CancelTerminal(Box<CancelTerminalRequest>, Value),
    /// `_ai.localix/browser/serve`: this connection serves the machine's browser (`browser.rs`).
    BrowserServe(BrowserServeParams),
    /// `_ai.localix/browser/call`: one MCP request to the machine's browser.
    BrowserCall(Box<BrowserCallParams>),
}

/// Reads `given` as `T`, keeping it as it came without cloning the JSON tree.
fn kept<T: serde::de::DeserializeOwned>(given: Value) -> Result<(T, Value), Error> {
    params_ref::<T>(&given).map(|parsed| (parsed, given))
}

impl Family for Call {
    fn parse(method: &str, given: Value) -> Parsed<Self> {
        let call = match method {
            "session/new" => params(given).map(|request| Self::New(Box::new(request))),
            "session/resume" => params(given).map(|request| Self::Resume(Box::new(request))),
            "session/prompt" => {
                kept(given).map(|(request, raw)| Self::Prompt(Box::new(request), raw))
            }
            "session/close" => params(given).map(Self::Close),
            "session/set_config_option" => {
                kept(given).map(|(request, raw)| Self::Configure(Box::new(request), raw))
            }
            "session/delete" => params(given).map(Self::Delete),
            "_ai.localix/session/history" => {
                params(given).map(|request| Self::History(Box::new(request)))
            }
            "_ai.localix/session/step" => {
                params(given).map(|request| Self::Step(Box::new(request)))
            }
            "session/options" => params(given).map(|request| Self::Options(Box::new(request))),
            "tool_call/cancel" => {
                kept(given).map(|(request, raw)| Self::CancelTool(Box::new(request), raw))
            }
            "terminal/cancel" => {
                kept(given).map(|(request, raw)| Self::CancelTerminal(Box::new(request), raw))
            }
            "_ai.localix/browser/serve" => params(given).map(Self::BrowserServe),
            "_ai.localix/browser/call" => {
                params(given).map(|call| Self::BrowserCall(Box::new(call)))
            }
            _ => return Parsed::Other(given),
        };
        Parsed::Mine(call)
    }

    fn method(&self) -> &'static str {
        match self {
            Self::New(_) => "session/new",
            Self::Resume(_) => "session/resume",
            Self::Prompt(..) => "session/prompt",
            Self::Close(_) => "session/close",
            Self::Configure(..) => "session/set_config_option",
            Self::Delete(_) => "session/delete",
            Self::History(_) => "_ai.localix/session/history",
            Self::Step(_) => "_ai.localix/session/step",
            Self::Options(_) => "session/options",
            Self::CancelTool(..) => "tool_call/cancel",
            Self::CancelTerminal(..) => "terminal/cancel",
            Self::BrowserServe(_) => "_ai.localix/browser/serve",
            Self::BrowserCall(_) => "_ai.localix/browser/call",
        }
    }
}

/// A client's notification about sessions.
#[derive(Debug, PartialEq)]
pub enum Note {
    /// `session/cancel`: stop the turn.
    Cancel(CancelSessionNotification),
}

impl Family for Note {
    fn parse(method: &str, given: Value) -> Parsed<Self> {
        match method {
            "session/cancel" => Parsed::Mine(params(given).map(Self::Cancel)),
            _ => Parsed::Other(given),
        }
    }

    fn method(&self) -> &'static str {
        match self {
            Self::Cancel(_) => "session/cancel",
        }
    }
}

/// A harness's request the sessions serve.
#[derive(Debug, PartialEq)]
pub enum HarnessCall {
    /// `session/request_permission`, its params as sent (checked against its ACP type).
    Permission(Value),
    /// `elicitation/create`: a form or a link, its params as sent (checked against its ACP type,
    /// whose modes and scopes `elicit.rs` reads).
    Elicitation(Value),
}

impl Family for HarnessCall {
    fn parse(method: &str, given: Value) -> Parsed<Self> {
        match method {
            "session/request_permission" => Parsed::Mine(
                kept::<RequestPermissionRequest>(given).map(|(_, raw)| Self::Permission(raw)),
            ),
            "elicitation/create" => Parsed::Mine(
                kept::<CreateElicitationRequest>(given).map(|(_, raw)| Self::Elicitation(raw)),
            ),
            _ => Parsed::Other(given),
        }
    }

    fn method(&self) -> &'static str {
        match self {
            Self::Permission(_) => "session/request_permission",
            Self::Elicitation(_) => "elicitation/create",
        }
    }
}

/// A `session/update`'s envelope: the harness's session and the update, kept as sent. The update
/// itself is passed on as the harness gave it (its kind is read in `kinds.rs`), not parsed into
/// its ACP type on every chunk.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Update {
    /// The harness's own session id.
    pub session_id: String,
    /// The update.
    pub update: Value,
    /// The notification's own `_meta`, if any.
    #[serde(rename = "_meta", default, skip_serializing_if = "Option::is_none")]
    pub meta: Option<Value>,
}

/// A harness's notification the sessions take.
#[derive(Debug, PartialEq)]
pub enum HarnessNote {
    /// `session/update`.
    Update(Box<Update>),
    /// `elicitation/complete`: a link's flow completed, its params as sent.
    Complete(Value),
}

impl Family for HarnessNote {
    fn parse(method: &str, given: Value) -> Parsed<Self> {
        match method {
            "session/update" => {
                Parsed::Mine(params(given).map(|update| Self::Update(Box::new(update))))
            }
            "elicitation/complete" => Parsed::Mine(
                kept::<CompleteElicitationNotification>(given).map(|(_, raw)| Self::Complete(raw)),
            ),
            _ => Parsed::Other(given),
        }
    }

    fn method(&self) -> &'static str {
        match self {
            Self::Update(_) => "session/update",
            Self::Complete(_) => "elicitation/complete",
        }
    }
}

/// What each call touches, for the gate (`access::touches`).
impl Touches for Call {
    fn touches(&self) -> Touched<'_> {
        match self {
            Self::New(request) => Touched::new_session(request),
            Self::Resume(request) => Touched::open(
                &request.session_id.0,
                Some(request.cwd.as_ref()),
                &request.mcp_servers,
            ),
            Self::Prompt(request, _) => Touched::session(&request.session_id.0),
            Self::Close(request) => Touched::session(&request.session_id.0),
            Self::Configure(request, _) => {
                Touched::option(&request.session_id.0, &request.config_id.0, &request.value)
            }
            Self::Delete(request) => Touched::session(&request.session_id.0),
            Self::History(request) => Touched::session(request.session_id.as_str()),
            Self::Step(request) => Touched::session(request.session_id.as_str()),
            Self::Options(request) => Touched::options(request),
            Self::CancelTool(request, _) => Touched::session(&request.session_id.0),
            Self::CancelTerminal(request, _) => Touched::session(&request.session_id.0),
            // Decided by the connection's device alone (the rows are `Only`).
            Self::BrowserServe(_) | Self::BrowserCall(_) => Touched::NOTHING,
        }
    }

    fn decided(&mut self, folder: String) -> Result<(), Error> {
        let cwd = match self {
            Self::New(request) => &mut request.cwd,
            Self::Resume(request) => &mut request.cwd,
            Self::Options(request) => &mut request.cwd,
            Self::Prompt(..)
            | Self::Close(_)
            | Self::Configure(..)
            | Self::Delete(_)
            | Self::History(_)
            | Self::Step(_)
            | Self::CancelTool(..)
            | Self::CancelTerminal(..)
            | Self::BrowserServe(_)
            | Self::BrowserCall(_) => return Ok(()),
        };
        *cwd = AbsolutePath::new(PathBuf::from(folder));
        Ok(())
    }
}
