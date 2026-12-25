//! What a client asks of the machine's devices, `_ai.localix/screens/*`: each method read into its
//! call. None names a session, a folder or a harness, so the gate reads `terminals.shell` alone.

use localixd_contracts::ext::Bare;
use localixd_contracts::ext::screens::{ScreenParams, ScreensCreateParams};
use serde_json::Value;

use crate::access::touches::{Touched, Touches};
use crate::route::{Family, Parsed, given, params};

/// A client's request of the devices.
#[derive(Debug, PartialEq)]
pub enum Call {
    /// `_ai.localix/screens/list`.
    List(Bare),
    /// `_ai.localix/screens/start`.
    Start(ScreenParams),
    /// `_ai.localix/screens/stop`.
    Stop(ScreenParams),
    /// `_ai.localix/screens/remove`.
    Remove(ScreenParams),
    /// `_ai.localix/screens/install`.
    Install(Bare),
    /// `_ai.localix/screens/create`.
    Create(ScreensCreateParams),
    /// `_ai.localix/screens/open`.
    Open(ScreenParams),
}

impl Family for Call {
    fn parse(method: &str, asked: Value) -> Parsed<Self> {
        Parsed::Mine(match method {
            "_ai.localix/screens/list" => params(given(asked)).map(Self::List),
            "_ai.localix/screens/start" => params(asked).map(Self::Start),
            "_ai.localix/screens/stop" => params(asked).map(Self::Stop),
            "_ai.localix/screens/remove" => params(asked).map(Self::Remove),
            "_ai.localix/screens/install" => params(given(asked)).map(Self::Install),
            "_ai.localix/screens/create" => params(asked).map(Self::Create),
            "_ai.localix/screens/open" => params(asked).map(Self::Open),
            _ => return Parsed::Other(asked),
        })
    }

    fn method(&self) -> &'static str {
        match self {
            Self::List(_) => "_ai.localix/screens/list",
            Self::Start(_) => "_ai.localix/screens/start",
            Self::Stop(_) => "_ai.localix/screens/stop",
            Self::Remove(_) => "_ai.localix/screens/remove",
            Self::Install(_) => "_ai.localix/screens/install",
            Self::Create(_) => "_ai.localix/screens/create",
            Self::Open(_) => "_ai.localix/screens/open",
        }
    }
}

impl Touches for Call {
    fn touches(&self) -> Touched<'_> {
        match self {
            Self::List(_)
            | Self::Start(_)
            | Self::Stop(_)
            | Self::Remove(_)
            | Self::Install(_)
            | Self::Create(_)
            | Self::Open(_) => Touched::NOTHING,
        }
    }
}
