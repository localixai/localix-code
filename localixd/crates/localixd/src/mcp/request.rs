//! Whether a request at the MCP bridge is meant for it, read from its head alone: a POST, from no
//! browser's page, to this machine's loopback by name, at an address with this run's secret, a
//! chat and a server's name. What is refused, and how it is answered.

use localixd_transport::{Head, Response};
use serde_json::json;

/// The addresses' secret, and how a request's head is checked against it.
#[derive(Debug)]
pub(super) struct Target {
    secret: String,
}

/// Why a request is refused, before or after its body is read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Refusal {
    /// Not a POST: the bridge keeps no stream and no session (`405`).
    Method,
    /// Sent from a browser's page, or to a host that is not this machine's loopback (`403`).
    Foreign,
    /// No address the bridge gave (`404`), the secret wrong or the chat or server not given.
    Unknown,
    /// No `content-length`, or a body in chunks (`411`).
    NoLength,
    /// A body past its bound (`413`, S6).
    TooLarge,
    /// A body that is not JSON: JSON-RPC's parse error (`400`).
    NotJson,
}

impl Refusal {
    /// The answer that says it.
    pub(super) fn response(self) -> Response {
        match self {
            Self::Method => Response::text(405, "only POST").with("allow", "POST"),
            Self::Foreign => Response::text(403, "not from this machine"),
            Self::Unknown => Response::text(404, "no such MCP server"),
            Self::NoLength => Response::text(411, "a body with its content-length"),
            Self::TooLarge => Response::text(413, "the message is too large"),
            Self::NotJson => {
                let error = json!({ "code": -32700, "message": "not JSON" });
                let body = json!({ "jsonrpc": "2.0", "id": null, "error": error });
                Response::json(400, body.to_string())
            }
        }
    }
}

impl Target {
    /// The target of addresses with `secret`.
    pub(super) const fn new(secret: String) -> Self {
        Self { secret }
    }

    /// The chat and the server's name a request is for, its path's two segments decoded; or why
    /// it is refused.
    pub(super) fn check(&self, head: &Head) -> Result<(String, String), Refusal> {
        if head.header("origin").is_some() || !head.header("host").is_some_and(loopback) {
            return Err(Refusal::Foreign);
        }
        let mut segments = head
            .path()
            .strip_prefix("/mcp/")
            .ok_or(Refusal::Unknown)?
            .split('/');
        let (Some(secret), Some(chat), Some(server), None) = (
            segments.next(),
            segments.next(),
            segments.next(),
            segments.next(),
        ) else {
            return Err(Refusal::Unknown);
        };
        if !same(secret.as_bytes(), self.secret.as_bytes()) {
            return Err(Refusal::Unknown);
        }
        if head.method() != "POST" {
            return Err(Refusal::Method);
        }
        match (decoded(chat), decoded(server)) {
            (Some(chat), Some(server)) => Ok((chat, server)),
            _ => Err(Refusal::Unknown),
        }
    }
}

/// Whether a `host` header names this machine's loopback: `127.0.0.1`, `localhost` or `[::1]`,
/// with any port.
fn loopback(host: &str) -> bool {
    let name = match host.strip_prefix('[') {
        Some(bracketed) => bracketed.split_once(']').map_or("", |(name, _)| name),
        None => host.split_once(':').map_or(host, |(name, _)| name),
    };
    matches!(name, "127.0.0.1" | "localhost" | "::1")
}

/// Whether two secrets are equal, in a time that does not depend on where they differ.
fn same(given: &[u8], kept: &[u8]) -> bool {
    given.len() == kept.len()
        && given
            .iter()
            .zip(kept)
            .fold(0_u8, |differ, (one, other)| differ | (one ^ other))
            == 0
}

/// A path's segment with its `%XX` decoded; none when it is not UTF-8 or a `%` is not followed
/// by two hex digits.
fn decoded(segment: &str) -> Option<String> {
    let bytes = segment.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while let Some(&byte) = bytes.get(at) {
        if byte == b'%' {
            let hex = bytes.get(at + 1..at + 3)?;
            let text = std::str::from_utf8(hex).ok()?;
            out.push(u8::from_str_radix(text, 16).ok()?);
            at += 3;
        } else {
            out.push(byte);
            at += 1;
        }
    }
    String::from_utf8(out).ok().filter(|text| !text.is_empty())
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use super::*;

    #[test]
    fn hosts_segments_and_secrets_are_read_strictly() {
        for host in ["127.0.0.1:4100", "localhost", "[::1]:9", "127.0.0.1"] {
            assert!(loopback(host), "{host}");
        }
        for host in ["evil.example:4100", "127.0.0.1.example", "[::2]:9", ""] {
            assert!(!loopback(host), "{host}");
        }
        assert_eq!(decoded("the%20browser").unwrap(), "the browser");
        assert_eq!(decoded("a%2Fb").unwrap(), "a/b");
        assert_eq!(decoded("x%2"), None);
        assert_eq!(decoded("x%zz"), None);
        assert_eq!(decoded("%FF"), None, "not UTF-8");
        assert_eq!(decoded(""), None);
        assert!(same(b"abc", b"abc"));
        assert!(!same(b"abc", b"abd"));
        assert!(!same(b"ab", b"abc"));
    }
}
