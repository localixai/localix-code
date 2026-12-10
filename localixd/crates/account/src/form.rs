//! `application/x-www-form-urlencoded` (the URL Standard's serializer, as OAuth 2.0 posts and
//! queries are written, RFC 6749 appendix B): every byte but the unreserved ones percent-encoded,
//! so a value can never end a pair or start another.

use std::fmt::Write as _;

/// Whether a byte goes as itself.
const fn unreserved(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~')
}

fn escaped(text: &str, out: &mut String) {
    for byte in text.bytes() {
        if unreserved(byte) {
            out.push(char::from(byte));
        } else {
            let _ = write!(out, "%{byte:02X}");
        }
    }
}

/// `pairs` as a form body or a query: `name=value&...`.
#[must_use]
pub(crate) fn encode(pairs: &[(&str, &str)]) -> String {
    let mut out = String::new();
    for (at, (name, value)) in pairs.iter().enumerate() {
        if at > 0 {
            out.push('&');
        }
        escaped(name, &mut out);
        out.push('=');
        escaped(value, &mut out);
    }
    out
}

/// `url` with `pairs` added to its query, which it may already have (RFC 6749 section 3.1: an
/// endpoint's own query is kept).
#[must_use]
pub(crate) fn with_query(url: &str, pairs: &[(&str, &str)]) -> String {
    let joint = if url.contains('?') { '&' } else { '?' };
    format!("{url}{joint}{}", encode(pairs))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_unreserved_bytes_go_as_themselves() {
        assert_eq!(
            encode(&[("a b", "c&d=e"), ("é", "~-._")]),
            "a%20b=c%26d%3De&%C3%A9=~-._"
        );
        assert_eq!(
            with_query("https://i.example/a", &[("x", "1")]),
            "https://i.example/a?x=1"
        );
        assert_eq!(
            with_query("https://i.example/a?k=v", &[("x", "/")]),
            "https://i.example/a?k=v&x=%2F"
        );
    }
}
