//! Whether the `serve` an `acp` reached is older than the `acp`'s own build, read from the
//! `initialize` it answered (no I/O): a `serve` started from another, older file before an update
//! keeps the folder until something ends it, and a client then reads an older daemon than the
//! one it installed. Older is a version below this build's under `ai.localix/daemon`, no such
//! key at all (releases before it), or a protocol below the one this build would have spoken to
//! the same client (`meta::spoken`, D9). An answer that is an error, or a version that is not
//! `major.minor.patch`, says nothing either way and is carried as it is.

use localixd_contracts::meta::{self, ProtocolMeta};
use serde_json::Value;

/// This build's version.
const OURS: &str = env!("CARGO_PKG_VERSION");

/// What an `initialize` answer says of its `serve`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Judged {
    /// Older than this build, and why.
    Older(Behind),
    /// This build's version or newer, speaking what this build would: left alone.
    NotOlder,
    /// Nothing to judge by.
    Unknown,
}

/// Why a `serve` is older.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Behind {
    /// Its answer says no `ai.localix/daemon`.
    Unversioned,
    /// Its version is below this build's.
    Version(String),
    /// It speaks a lower protocol than this build would to the same client.
    Protocol {
        /// The one it spoke.
        its: u64,
        /// The one this build would.
        ours: u32,
    },
}

impl std::fmt::Display for Behind {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Unversioned => write!(f, "it says no version (older than {OURS})"),
            Self::Version(its) => write!(f, "version {its} is older than {OURS}"),
            Self::Protocol { its, ours } => write!(f, "protocol {its} is below {ours}"),
        }
    }
}

/// Judges the `serve` that gave `answer` to the client's `initialize`, `asked`.
#[must_use]
pub fn judge(asked: &str, answer: &str) -> Judged {
    let Ok(answer) = serde_json::from_str::<Value>(answer) else {
        return Judged::Unknown;
    };
    let Some(result) = answer.get("result").filter(|result| result.is_object()) else {
        return Judged::Unknown;
    };
    let Some(daemon) = result.pointer("/_meta/ai.localix~1daemon") else {
        return Judged::Older(Behind::Unversioned);
    };
    let Some(its) = daemon.get("version").and_then(Value::as_str) else {
        return Judged::Older(Behind::Unversioned);
    };
    let (Some(its_number), Some(ours_number)) = (numbers(its), numbers(OURS)) else {
        return Judged::Unknown;
    };
    if its_number < ours_number {
        return Judged::Older(Behind::Version(its.to_owned()));
    }
    let ours = meta::spoken(advertised(asked));
    match daemon.get("protocol").and_then(Value::as_u64) {
        Some(its) if its < u64::from(ours) => Judged::Older(Behind::Protocol { its, ours }),
        _ => Judged::NotOlder,
    }
}

/// The protocol the client's `initialize` advertised: under `capabilities._meta` (v2) or
/// `clientCapabilities._meta` (v1).
fn advertised(asked: &str) -> Option<ProtocolMeta> {
    let asked = serde_json::from_str::<Value>(asked).ok()?;
    let params = asked.get("params")?;
    let capabilities = params
        .get("capabilities")
        .or_else(|| params.get("clientCapabilities"))?;
    meta::advertised(capabilities.get("_meta")?.as_object())
}

/// A version's `major.minor.patch`, a pre-release or build after it set aside.
fn numbers(version: &str) -> Option<(u64, u64, u64)> {
    let core = version.split(['-', '+']).next()?;
    let mut parts = core.split('.').map(str::parse::<u64>);
    let numbers = (
        parts.next()?.ok()?,
        parts.next()?.ok()?,
        parts.next()?.ok()?,
    );
    parts.next().is_none().then_some(numbers)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ASKED: &str = r#"{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":2,"capabilities":{}}}"#;

    fn answer(meta: &str) -> String {
        format!(r#"{{"jsonrpc":"2.0","id":0,"result":{{"protocolVersion":2{meta}}}}}"#)
    }

    fn daemon(version: &str, protocol: u32) -> String {
        answer(&format!(
            r#","_meta":{{"ai.localix/daemon":{{"version":"{version}","protocol":{protocol}}}}}"#
        ))
    }

    #[test]
    fn no_daemon_key_is_older() {
        assert_eq!(
            judge(ASKED, &answer("")),
            Judged::Older(Behind::Unversioned)
        );
    }

    #[test]
    fn a_lower_version_is_older_and_the_same_or_higher_is_not() {
        let ours = meta::LOCALIX_PROTOCOL;
        let older = judge(ASKED, &daemon("0.0.9", ours));
        assert_eq!(older, Judged::Older(Behind::Version("0.0.9".to_owned())));
        assert_eq!(judge(ASKED, &daemon(OURS, ours)), Judged::NotOlder);
        assert_eq!(judge(ASKED, &daemon("99.0.0", ours)), Judged::NotOlder);
        assert_eq!(judge(ASKED, &daemon("99.0.0-rc.1", ours)), Judged::NotOlder);
    }

    #[test]
    fn a_protocol_below_what_this_build_speaks_to_the_client_is_older() {
        let ours = meta::LOCALIX_PROTOCOL;
        let judged = judge(ASKED, &daemon(OURS, ours - 1));
        let its = u64::from(ours - 1);
        assert_eq!(judged, Judged::Older(Behind::Protocol { its, ours }));
    }

    #[test]
    fn errors_and_unreadable_versions_say_nothing() {
        let error = r#"{"jsonrpc":"2.0","id":0,"error":{"code":-32022,"message":"no"}}"#;
        assert_eq!(judge(ASKED, error), Judged::Unknown);
        assert_eq!(judge(ASKED, "not json"), Judged::Unknown);
        let ours = meta::LOCALIX_PROTOCOL;
        assert_eq!(judge(ASKED, &daemon("next", ours)), Judged::Unknown);
    }
}
