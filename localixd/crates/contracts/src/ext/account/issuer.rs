//! The OpenID Connect issuer the daemon signs in with, and the one rule every address a sign-in
//! hands a client is held to: it is on the issuer's origin. An issuer is `https://`, or
//! `http://` to this machine alone (a test's or a developer's own server), so a code or a token
//! never crosses a network in the clear.

use super::DEFAULT_ISSUER;
use crate::wire::text;

/// The origin of `url` (`scheme://authority`, the authority lower-cased), or `None` when it is
/// not an `http(s)` address, has no host, or carries a user (`https://issuer@elsewhere/` is
/// `elsewhere`'s, so it is refused rather than read).
#[must_use]
pub fn origin(url: &str) -> Option<String> {
    let (scheme, rest) = url.split_once("://")?;
    if scheme != "https" && scheme != "http" {
        return None;
    }
    let end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let authority = rest.get(..end)?;
    let fine = |byte: u8| byte.is_ascii_alphanumeric() || b".-:[]".contains(&byte);
    if authority.is_empty() || authority.starts_with(':') || !authority.bytes().all(fine) {
        return None;
    }
    Some(format!("{scheme}://{}", authority.to_ascii_lowercase()))
}

/// Whether `host` (with its port, if any) names this machine.
fn loopback(authority: &str) -> bool {
    let host = if let Some(bracketed) = authority.strip_prefix('[') {
        bracketed.split_once(']').map_or("", |(host, _)| host)
    } else {
        authority
            .split_once(':')
            .map_or(authority, |(host, _)| host)
    };
    matches!(host, "127.0.0.1" | "::1" | "localhost")
}

fn issuer(text: &str) -> Option<&str> {
    let kept = text.strip_suffix('/').unwrap_or(text);
    let origin = origin(kept)?;
    let path = kept.get(origin.len()..)?;
    let path_fine = |byte: u8| byte.is_ascii_alphanumeric() || b"/-._~".contains(&byte);
    let secure = origin.starts_with("https://");
    let authority = origin
        .split_once("://")
        .map_or("", |(_, authority)| authority);
    let same_case = kept.get(..origin.len()) == Some(origin.as_str());
    (same_case && path.bytes().all(path_fine) && (secure || loopback(authority))).then_some(kept)
}

text!(
    /// An issuer as RFC 8414 and OpenID Connect Discovery name one: `https://` with a host and
    /// perhaps a path, no query, fragment or user, written without a last `/`; `http://` only to
    /// this machine (`127.0.0.1`, `[::1]`, `localhost`). A last `/` given is dropped.
    Issuer,
    "an issuer address (https://, or http:// to this machine)",
    issuer
);

/// The Localix Account ([`DEFAULT_ISSUER`]), which a daemon signs in with unless told otherwise.
impl Default for Issuer {
    fn default() -> Self {
        Self(DEFAULT_ISSUER.to_owned())
    }
}

impl Issuer {
    /// The issuer's origin, `scheme://host[:port]`.
    #[must_use]
    pub fn origin(&self) -> String {
        origin(self.as_str()).unwrap_or_default()
    }

    /// Whether `url` is on the issuer's origin: the one rule for every address a sign-in hands a
    /// client or the daemon fetches.
    #[must_use]
    pub fn holds(&self, url: &str) -> bool {
        origin(url).is_some_and(|theirs| theirs == self.origin())
    }

    /// The address of its discovery document (OpenID Connect Discovery section 4).
    #[must_use]
    pub fn discovery(&self) -> String {
        format!("{}/.well-known/openid-configuration", self.as_str())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn issuer(text: &str) -> Option<String> {
        Issuer::try_from(text.to_owned()).ok().map(String::from)
    }

    #[test]
    fn an_issuer_is_https_or_loopback_http_and_loses_a_last_slash() {
        assert_eq!(
            issuer("https://platform.localix.ai/").as_deref(),
            Some("https://platform.localix.ai")
        );
        assert_eq!(
            issuer("https://id.example/tenant").as_deref(),
            Some("https://id.example/tenant")
        );
        assert_eq!(
            issuer("http://127.0.0.1:8080").as_deref(),
            Some("http://127.0.0.1:8080")
        );
        assert_eq!(issuer("http://[::1]:9").as_deref(), Some("http://[::1]:9"));
        assert_eq!(
            issuer("http://localhost:1").as_deref(),
            Some("http://localhost:1")
        );
        for refused in [
            "http://platform.localix.ai",
            "http://127.0.0.1.example",
            "https://a@b.example",
            "https://b.example?x=1",
            "https://b.example#x",
            "https://B.example",
            "ftp://b.example",
            "https://",
            "https://b.example/a b",
        ] {
            assert_eq!(issuer(refused), None, "{refused}");
        }
    }

    #[test]
    fn the_default_is_the_localix_account_and_a_fine_issuer() {
        let default = Issuer::default();
        assert_eq!(issuer(default.as_str()).as_deref(), Some(DEFAULT_ISSUER));
    }

    #[test]
    fn an_address_is_held_by_its_origin_alone() {
        let Ok(issuer) = Issuer::try_from("https://platform.localix.ai".to_owned()) else {
            panic!("a fine issuer");
        };
        assert!(issuer.holds("https://platform.localix.ai/device?user_code=AB"));
        assert!(issuer.holds("https://PLATFORM.localix.ai/x"));
        assert!(!issuer.holds("https://platform.localix.ai.evil.example/x"));
        assert!(!issuer.holds("https://platform.localix.ai@evil.example/x"));
        assert!(!issuer.holds("http://platform.localix.ai/x"));
        assert!(!issuer.holds("https://platform.localix.ai:444/x"));
        assert_eq!(
            issuer.discovery(),
            "https://platform.localix.ai/.well-known/openid-configuration"
        );
    }
}
