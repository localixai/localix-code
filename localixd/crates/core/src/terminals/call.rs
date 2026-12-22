//! The terminals family's calls, parsed from their params by the contract's own types, and what
//! each touches for the gate: only `open` names anything the gate reads (its source and folder);
//! a call on an open terminal is decided by the terminal's own need, in the family (S1).

use localixd_contracts::acp::Error;
use localixd_contracts::ext::Bare;
use localixd_contracts::ext::terminal_input::TerminalsInputParams;
use localixd_contracts::ext::terminal_read::{TerminalsTextParams, TerminalsWaitParams};
use localixd_contracts::ext::terminal_view::{
    TerminalsFindParams, TerminalsLinkAtParams, TerminalsScrollToParams, TerminalsSelectParams,
};
use localixd_contracts::ext::terminals::{
    TerminalRef, TerminalsOfProcessParams, TerminalsOpenParams, TerminalsResizeParams,
    TerminalsScrollParams,
};
use localixd_contracts::ids::TerminalId;
use serde_json::Value;

use crate::access::touches::{Touched, Touches};
use crate::files::given;
use crate::route::{Family, Parsed, params};

/// A client's request of the daemon's terminals.
#[derive(Debug, PartialEq)]
pub enum Call {
    /// `_ai.localix/terminals/open`.
    Open(Box<TerminalsOpenParams>),
    /// `_ai.localix/terminals/list`.
    List(Bare),
    /// `_ai.localix/terminals/follow`.
    Follow(Bare),
    /// `_ai.localix/terminals/unfollow`.
    Unfollow(Bare),
    /// `_ai.localix/terminals/attach`.
    Attach(Box<TerminalRef>),
    /// `_ai.localix/terminals/detach`.
    Detach(Box<TerminalRef>),
    /// `_ai.localix/terminals/input`.
    Input(Box<TerminalsInputParams>),
    /// `_ai.localix/terminals/resize`.
    Resize(Box<TerminalsResizeParams>),
    /// `_ai.localix/terminals/scroll`.
    Scroll(Box<TerminalsScrollParams>),
    /// `_ai.localix/terminals/scrollTo`.
    ScrollTo(Box<TerminalsScrollToParams>),
    /// `_ai.localix/terminals/select`.
    Select(Box<TerminalsSelectParams>),
    /// `_ai.localix/terminals/copy`.
    Copy(Box<TerminalRef>),
    /// `_ai.localix/terminals/find`.
    Find(Box<TerminalsFindParams>),
    /// `_ai.localix/terminals/linkAt`.
    LinkAt(Box<TerminalsLinkAtParams>),
    /// `_ai.localix/terminals/text`.
    Text(Box<TerminalsTextParams>),
    /// `_ai.localix/terminals/snapshot`.
    Snapshot(Box<TerminalRef>),
    /// `_ai.localix/terminals/wait`.
    Wait(Box<TerminalsWaitParams>),
    /// `_ai.localix/terminals/close`.
    Close(Box<TerminalRef>),
    /// `_ai.localix/terminals/clear`.
    Clear(Box<TerminalRef>),
    /// `_ai.localix/terminals/ofProcess`.
    OfProcess(Box<TerminalsOfProcessParams>),
}

impl Family for Call {
    fn parse(method: &str, given: Value) -> Parsed<Self> {
        let given = self::given(given);
        Parsed::Mine(match method {
            "_ai.localix/terminals/open" => params(given).map(|p| Self::Open(Box::new(p))),
            "_ai.localix/terminals/list" => params(given).map(Self::List),
            "_ai.localix/terminals/follow" => params(given).map(Self::Follow),
            "_ai.localix/terminals/unfollow" => params(given).map(Self::Unfollow),
            "_ai.localix/terminals/attach" => params(given).map(|p| Self::Attach(Box::new(p))),
            "_ai.localix/terminals/detach" => params(given).map(|p| Self::Detach(Box::new(p))),
            "_ai.localix/terminals/input" => params(given).map(|p| Self::Input(Box::new(p))),
            "_ai.localix/terminals/resize" => params(given).map(|p| Self::Resize(Box::new(p))),
            "_ai.localix/terminals/scroll" => params(given).map(|p| Self::Scroll(Box::new(p))),
            "_ai.localix/terminals/scrollTo" => params(given).map(|p| Self::ScrollTo(Box::new(p))),
            "_ai.localix/terminals/select" => params(given).map(|p| Self::Select(Box::new(p))),
            "_ai.localix/terminals/copy" => params(given).map(|p| Self::Copy(Box::new(p))),
            "_ai.localix/terminals/find" => params(given).map(|p| Self::Find(Box::new(p))),
            "_ai.localix/terminals/linkAt" => params(given).map(|p| Self::LinkAt(Box::new(p))),
            "_ai.localix/terminals/text" => params(given).map(|p| Self::Text(Box::new(p))),
            "_ai.localix/terminals/snapshot" => params(given).map(|p| Self::Snapshot(Box::new(p))),
            "_ai.localix/terminals/wait" => params(given).map(|p| Self::Wait(Box::new(p))),
            "_ai.localix/terminals/close" => params(given).map(|p| Self::Close(Box::new(p))),
            "_ai.localix/terminals/clear" => params(given).map(|p| Self::Clear(Box::new(p))),
            "_ai.localix/terminals/ofProcess" => {
                params(given).map(|p| Self::OfProcess(Box::new(p)))
            }
            _ => return Parsed::Other(given),
        })
    }

    fn method(&self) -> &'static str {
        match self {
            Self::Open(_) => "_ai.localix/terminals/open",
            Self::List(_) => "_ai.localix/terminals/list",
            Self::Follow(_) => "_ai.localix/terminals/follow",
            Self::Unfollow(_) => "_ai.localix/terminals/unfollow",
            Self::Attach(_) => "_ai.localix/terminals/attach",
            Self::Detach(_) => "_ai.localix/terminals/detach",
            Self::Input(_) => "_ai.localix/terminals/input",
            Self::Resize(_) => "_ai.localix/terminals/resize",
            Self::Scroll(_) => "_ai.localix/terminals/scroll",
            Self::ScrollTo(_) => "_ai.localix/terminals/scrollTo",
            Self::Select(_) => "_ai.localix/terminals/select",
            Self::Copy(_) => "_ai.localix/terminals/copy",
            Self::Find(_) => "_ai.localix/terminals/find",
            Self::LinkAt(_) => "_ai.localix/terminals/linkAt",
            Self::Text(_) => "_ai.localix/terminals/text",
            Self::Snapshot(_) => "_ai.localix/terminals/snapshot",
            Self::Wait(_) => "_ai.localix/terminals/wait",
            Self::Close(_) => "_ai.localix/terminals/close",
            Self::Clear(_) => "_ai.localix/terminals/clear",
            Self::OfProcess(_) => "_ai.localix/terminals/ofProcess",
        }
    }
}

impl Call {
    /// The terminal a call on an open one names; none for `open`, `list`, `follow`,
    /// `unfollow` and `ofProcess`.
    pub(super) fn terminal(&self) -> Option<&TerminalId> {
        match self {
            Self::Open(_)
            | Self::List(_)
            | Self::Follow(_)
            | Self::Unfollow(_)
            | Self::OfProcess(_) => None,
            Self::Attach(p)
            | Self::Detach(p)
            | Self::Close(p)
            | Self::Clear(p)
            | Self::Copy(p)
            | Self::Snapshot(p) => Some(&p.terminal_id),
            Self::Text(p) => Some(&p.terminal_id),
            Self::Wait(p) => Some(&p.terminal_id),
            Self::ScrollTo(p) => Some(&p.terminal_id),
            Self::Select(p) => Some(&p.terminal_id),
            Self::Find(p) => Some(&p.terminal_id),
            Self::LinkAt(p) => Some(&p.terminal_id),
            Self::Scroll(p) => Some(&p.terminal_id),
            Self::Input(p) => Some(&p.terminal_id),
            Self::Resize(p) => Some(&p.terminal_id),
        }
    }
}

impl Touches for Call {
    fn touches(&self) -> Touched<'_> {
        match self {
            Self::Open(p) => Touched::terminal(&p.source, p.cwd.as_deref()),
            Self::List(_)
            | Self::Follow(_)
            | Self::Unfollow(_)
            | Self::Attach(_)
            | Self::Detach(_)
            | Self::Input(_)
            | Self::Resize(_)
            | Self::Scroll(_)
            | Self::ScrollTo(_)
            | Self::Select(_)
            | Self::Copy(_)
            | Self::Find(_)
            | Self::LinkAt(_)
            | Self::Text(_)
            | Self::Snapshot(_)
            | Self::Wait(_)
            | Self::Close(_)
            | Self::Clear(_)
            | Self::OfProcess(_) => Touched::NOTHING,
        }
    }

    fn decided(&mut self, folder: String) -> Result<(), Error> {
        if let Self::Open(p) = self {
            p.cwd = Some(folder);
        }
        Ok(())
    }
}
