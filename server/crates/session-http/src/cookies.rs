//! The service's two cookies (docs/SESSION.md, "Cookies"), both `__Host-` with `Path=/`, `Secure`,
//! `HttpOnly`, `SameSite=Lax` and no `Domain`: a sign-in under way and the session. Only these two
//! are read from a request; no other is set.

use axum::http::{HeaderMap, header};
use session_domain::Seconds;

/// A sign-in under way.
pub(crate) const FLOW: &str = "__Host-localix_code_flow";
/// The session.
pub(crate) const SESSION: &str = "__Host-localix_code";

/// A cookie to set, or to clear with `Max-Age=0`.
pub(crate) struct Cookie {
    name: &'static str,
    value: String,
    max_age: u64,
}

impl Cookie {
    /// The flow cookie `value`, for `life`.
    pub(crate) fn flow(value: String, life: Seconds) -> Self {
        Self {
            name: FLOW,
            value,
            max_age: life.secs(),
        }
    }

    /// The session cookie `value`, for `left`.
    pub(crate) fn session(value: String, left: Seconds) -> Self {
        Self {
            name: SESSION,
            value,
            max_age: left.secs(),
        }
    }

    /// The flow cookie cleared.
    pub(crate) fn clear_flow() -> Self {
        Self {
            name: FLOW,
            value: String::new(),
            max_age: 0,
        }
    }

    /// The session cookie cleared.
    pub(crate) fn clear_session() -> Self {
        Self {
            name: SESSION,
            value: String::new(),
            max_age: 0,
        }
    }

    /// The `Set-Cookie` value.
    pub(crate) fn header(&self) -> String {
        format!(
            "{}={}; Path=/; Max-Age={}; Secure; HttpOnly; SameSite=Lax",
            self.name, self.value, self.max_age
        )
    }
}

/// The value of the cookie `name` the request carries, its first; none when absent or empty.
pub(crate) fn read(headers: &HeaderMap, name: &str) -> Option<String> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .find(|(k, _)| *k == name)
        .map(|(_, v)| v.trim().to_owned())
        .filter(|v| !v.is_empty())
}

#[cfg(test)]
#[path = "cookies_tests.rs"]
mod tests;
