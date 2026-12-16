//! What `GET /auth/signin` asks (docs/SESSION.md, "Signing in"): the way to sign in, whether the
//! issuer answers with nothing shown, and where the page was; and how a sign-in's outcome is told
//! back to the page, in its address's query (`?signin=<code>`).

use alloc::string::String;

/// The longest return path kept, in bytes.
const MAX_RETURN: usize = 2048;
/// The longest issuer error code passed on.
const MAX_CODE: usize = 64;

/// A way to sign in the issuer offers.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Provider {
    /// GitHub.
    GitHub,
    /// Google.
    Google,
}

impl Provider {
    /// The provider named `name` (`github` or `google`).
    #[must_use]
    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "github" => Some(Self::GitHub),
            "google" => Some(Self::Google),
            _ => None,
        }
    }

    /// Its name on the wire.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::GitHub => "github",
            Self::Google => "google",
        }
    }
}

/// Where the page was: a path of the service's origin; anything else is `/`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ReturnPath(String);

impl ReturnPath {
    /// The path `raw`, when it starts with `/` and not `//`, holds no backslash, whitespace or
    /// control character and is at most 2048 bytes; otherwise `/`. A browser reads `/\host` as
    /// `//host`, another origin, so a backslash is refused like a second slash.
    #[must_use]
    pub fn parse(raw: Option<&str>) -> Self {
        let usable = raw.filter(|p| {
            p.starts_with('/')
                && !p.starts_with("//")
                && p.len() <= MAX_RETURN
                && !p
                    .chars()
                    .any(|c| c == '\\' || c.is_whitespace() || c.is_control())
        });
        Self(String::from(usable.unwrap_or("/")))
    }

    /// The path as kept.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// The path with `signin=<code>` added to its query, before any fragment.
    #[must_use]
    pub fn with_outcome(&self, outcome: &Outcome) -> String {
        let (path, fragment) = self
            .0
            .split_once('#')
            .map_or((self.0.as_str(), None), |(p, f)| (p, Some(f)));
        let joint = if path.contains('?') { '&' } else { '?' };
        let mut out = String::from(path);
        out.push(joint);
        out.push_str("signin=");
        out.push_str(outcome.code());
        if let Some(fragment) = fragment {
            out.push('#');
            out.push_str(fragment);
        }
        out
    }
}

/// A sign-in that did not make a session, as the page is told it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// No flow, an unknown or expired one, or a `state` not the flow's: `forged`.
    Forged,
    /// The code could not be exchanged, or what came back did not hold: `failed`.
    Failed,
    /// The issuer's own `error`, kept when it is 1 to 64 of `a-z_`, else `error`.
    Issuer(String),
}

impl Outcome {
    /// The issuer's `error` as the page is told it.
    #[must_use]
    pub fn issuer(raw: &str) -> Self {
        let plain = !raw.is_empty()
            && raw.len() <= MAX_CODE
            && raw.bytes().all(|b| b.is_ascii_lowercase() || b == b'_');
        Self::Issuer(String::from(if plain { raw } else { "error" }))
    }

    /// The code in `?signin=`.
    #[must_use]
    pub fn code(&self) -> &str {
        match self {
            Self::Forged => "forged",
            Self::Failed => "failed",
            Self::Issuer(code) => code,
        }
    }
}

/// `GET /auth/signin`'s query read: the way, whether quiet, where to return.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SignInAsk {
    /// The way to sign in, when one was named; none lets the issuer offer its ways.
    pub provider: Option<Provider>,
    /// `quiet=1`: the issuer answers with nothing shown (`prompt=none`).
    pub quiet: bool,
    /// Where the page was.
    pub back: ReturnPath,
}

impl SignInAsk {
    /// The ask of the query's raw `provider`, `quiet` and `return`; an unknown provider is none.
    #[must_use]
    pub fn read(provider: Option<&str>, quiet: Option<&str>, back: Option<&str>) -> Self {
        Self {
            provider: provider.and_then(Provider::parse),
            quiet: quiet == Some("1"),
            back: ReturnPath::parse(back),
        }
    }
}

#[cfg(test)]
#[path = "signin_tests.rs"]
mod tests;
