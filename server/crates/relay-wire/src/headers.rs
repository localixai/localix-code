//! The two request headers the relay reads (docs/RELAY.md, "Admission"):
//! `Sec-WebSocket-Protocol`, which must offer `localix-relay.v2`, and `Authorization`, whose
//! bearer token is the access token.

/// The relay's one subprotocol.
pub const SUBPROTOCOL: &str = "localix-relay.v2";

/// Whether the values of `Sec-WebSocket-Protocol` (each a comma-separated list) offer ours.
pub fn offers_subprotocol<'a>(values: impl IntoIterator<Item = &'a str>) -> bool {
    values
        .into_iter()
        .flat_map(|v| v.split(','))
        .any(|p| p.trim() == SUBPROTOCOL)
}

/// The token of an `Authorization: Bearer <token>` value; the scheme is read without case
/// (RFC 6750 2.1), the token is one non-empty word.
#[must_use]
pub fn bearer(value: &str) -> Option<&str> {
    let (scheme, token) = value.split_once(' ')?;
    let token = token.trim_start_matches(' ');
    let word = !token.is_empty() && !token.contains(char::is_whitespace);
    (scheme.eq_ignore_ascii_case("bearer") && word).then_some(token)
}

#[cfg(test)]
#[path = "headers_tests.rs"]
mod tests;
