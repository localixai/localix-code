//! The greeting: what a client says of itself, and the judgement of what the daemon answers. Pure:
//! an application with a transport of its own runs it itself.

use std::collections::BTreeMap;
use std::fmt;

use crate::protocol::meta::{AiLocalixDaemon, AiLocalixProtocol, Key as _};
use crate::protocol::types::{
    ClientCapabilities, DaemonMeta, Implementation, InitializeRequest, InitializeResponse, Integer,
};

/// The version of ACP this SDK speaks (D3: the daemon's core speaks v2).
pub const ACP_VERSION: u32 = 2;

/// The number of the daemon's extension this SDK speaks: the daemon's own `LOCALIX_PROTOCOL`
/// (`crates/contracts/src/meta.rs`), to which a test holds it. A newer daemon answers in it.
pub const LOCALIX_PROTOCOL: u32 = 6;

/// The oldest number of a daemon this SDK works with. An older daemon is to be updated.
pub const OLDEST_DAEMON_PROTOCOL: u32 = 6;

/// The params of `initialize`: this client, what it can do, and the extension advertised.
#[must_use]
pub fn hello(client: Implementation, mut can: ClientCapabilities) -> InitializeRequest {
    let mut meta = can.meta.flatten().unwrap_or_default();
    let number = serde_json::Value::from(LOCALIX_PROTOCOL);
    meta.insert(AiLocalixProtocol::NAME.to_owned(), number);
    can.meta = Some(Some(meta));
    let mut hello = InitializeRequest::new(ACP_VERSION.into(), client);
    hello.capabilities = Some(can);
    hello
}

/// Who answered.
#[derive(Clone, Debug, PartialEq)]
pub enum Speaker {
    /// localixd, with its extension, and what it says of itself.
    Localixd(Box<DaemonMeta>),
    /// Another agent of ACP v2: it has none of the extension's methods.
    Acp,
}

/// Why a client cannot go on with what answered.
#[derive(Clone, Debug, PartialEq)]
pub enum Unfit {
    /// It speaks another version of ACP.
    Version(Integer),
    /// It speaks a number of the extension this SDK does not work with: the older side is to be
    /// updated.
    Protocol {
        /// The daemon's number.
        daemon: Integer,
        /// The daemon's version, when it said it.
        version: Option<String>,
    },
    /// What it says of itself under this `_meta` key is missing or of another shape.
    Meta {
        /// The key.
        key: &'static str,
        /// What is wrong.
        why: String,
    },
}

impl fmt::Display for Unfit {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Version(v) => write!(f, "it speaks version {v} of ACP, and not {ACP_VERSION}"),
            Self::Protocol { daemon, version } => {
                let version = version.as_deref().unwrap_or("of an unknown version");
                let older = *daemon < Integer::from(OLDEST_DAEMON_PROTOCOL);
                let who = if older { "localixd" } else { "this program" };
                write!(
                    f,
                    "localixd {version} speaks protocol {daemon}, and this program {LOCALIX_PROTOCOL}: update {who}"
                )
            }
            Self::Meta { key, why } => write!(f, "what localixd says under {key}: {why}"),
        }
    }
}

impl std::error::Error for Unfit {}

/// Judges the answer to [`hello`].
///
/// # Errors
///
/// When a client of this SDK cannot go on with what answered.
pub fn judge(answer: &InitializeResponse) -> Result<Speaker, Unfit> {
    if answer.protocol_version != Integer::from(ACP_VERSION) {
        return Err(Unfit::Version(answer.protocol_version));
    }
    let none = BTreeMap::new();
    let said = answer.meta.iter().flatten().next().unwrap_or(&none);
    let daemon = AiLocalixDaemon::get(said).map_err(|e| unfit(AiLocalixDaemon::NAME, &e));
    let can = answer.capabilities.iter().filter_map(|c| c.meta.as_ref());
    let can = can.flatten().next().unwrap_or(&none);
    let number = AiLocalixProtocol::get(can).map_err(|e| unfit(AiLocalixProtocol::NAME, &e))?;
    let Some(number) = number else {
        return Ok(Speaker::Acp);
    };
    let served = Integer::from(OLDEST_DAEMON_PROTOCOL)..=Integer::from(LOCALIX_PROTOCOL);
    if !served.contains(&number) {
        let version = daemon.ok().flatten().map(|d| d.version);
        return Err(Unfit::Protocol {
            daemon: number,
            version,
        });
    }
    let missing = "it is not there";
    let daemon = daemon?.ok_or_else(|| unfit(AiLocalixDaemon::NAME, &missing))?;
    Ok(Speaker::Localixd(Box::new(daemon)))
}

fn unfit(key: &'static str, why: &dyn fmt::Display) -> Unfit {
    Unfit::Meta {
        key,
        why: why.to_string(),
    }
}
