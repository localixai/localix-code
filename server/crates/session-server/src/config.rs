//! The session service's configuration file (docs/SESSION.md, "Configuration"), read strictly:
//! an unknown key, an address the service may not use, a metrics address that is not loopback, or
//! a time that cannot work stops the start with a message that names it. Times are in seconds.
//! The client's secret and the sealing key are never here (`wiring.rs` reads them).

use serde::Deserialize;
use std::net::SocketAddr;
use std::path::PathBuf;

/// The service's configuration.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Config {
    /// The account service.
    pub(crate) issuer: String,
    /// This service's client there (a `web_server`).
    pub(crate) client: String,
    /// The page's origin: cookies, redirects, the same-origin check.
    pub(crate) origin: String,
    /// Where the service answers under the origin.
    pub(crate) path: String,
    /// The relay: the resource of its token, and where it is called.
    pub(crate) relay: String,
    pub(crate) bind: SocketAddr,
    /// Where `GET /metrics` listens: a loopback address.
    pub(crate) metrics_bind: SocketAddr,
    pub(crate) store: StoreConfig,
    #[serde(default)]
    pub(crate) timing: Timing,
}

/// `[store]`.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct StoreConfig {
    pub(crate) kind: StoreKind,
    pub(crate) max_connections: Option<u32>,
    pub(crate) acquire_timeout: Option<u64>,
}

/// The two stores.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum StoreKind {
    /// In the process, gone when it exits.
    Memory,
    /// Postgres, through `SESSION_SERVER_DATABASE_URL`.
    Postgres,
}

/// `[timing]`, in seconds.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub(crate) struct Timing {
    /// How long a sign-in may take.
    pub(crate) flow: u64,
    /// How long a session lives without a request.
    pub(crate) idle: u64,
    /// How long a session lives at most.
    pub(crate) max: u64,
    /// How old the profile kept may be before UserInfo is asked again.
    pub(crate) profile: u64,
    /// The shortest gap between two fetches of the issuer's keys.
    pub(crate) keys_refetch: u64,
    /// The longest a call to the issuer or the relay waits.
    pub(crate) upstream: u64,
}

impl Default for Timing {
    fn default() -> Self {
        Self {
            flow: 600,
            idle: 2_592_000,
            max: 7_776_000,
            profile: 86_400,
            keys_refetch: 30,
            upstream: 10,
        }
    }
}

/// Why the configuration cannot be used.
#[derive(Debug)]
pub(crate) enum ConfigError {
    Usage,
    Read(PathBuf, std::io::Error),
    Parse(PathBuf, toml::de::Error),
    Invalid(&'static str),
}

impl std::fmt::Display for ConfigError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Usage => write!(
                f,
                "usage: session-server --config <file.toml> | session-server migrate"
            ),
            Self::Read(p, e) => write!(f, "cannot read {}: {e}", p.display()),
            Self::Parse(p, e) => write!(f, "{} is not a valid configuration: {e}", p.display()),
            Self::Invalid(why) => write!(f, "invalid configuration: {why}"),
        }
    }
}

impl std::error::Error for ConfigError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Read(_, e) => Some(e),
            Self::Parse(_, e) => Some(e),
            Self::Usage | Self::Invalid(_) => None,
        }
    }
}

/// What the binary is asked to do.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Command {
    /// `--config <file>`: serve by the file.
    Serve(PathBuf),
    /// `migrate`: bring the database of `SESSION_SERVER_DATABASE_OWNER_URL` to head, then stop.
    Migrate,
}

/// The command from the arguments: `--config <file>`, or `migrate`.
pub(crate) fn command_from(args: impl Iterator<Item = String>) -> Result<Command, ConfigError> {
    let args: Vec<String> = args.collect();
    match args
        .iter()
        .map(String::as_str)
        .collect::<Vec<_>>()
        .as_slice()
    {
        ["--config", file] => Ok(Command::Serve(PathBuf::from(file))),
        ["migrate"] => Ok(Command::Migrate),
        _ => Err(ConfigError::Usage),
    }
}

/// The host part of `authority` (`host[:port]` or `[ipv6][:port]`); empty if malformed.
fn authority_host(authority: &str) -> &str {
    if authority.starts_with('[') {
        let Some(end) = authority.find(']') else {
            return "";
        };
        let after = authority.get(end + 1..).unwrap_or_default();
        let port_ok = after.is_empty()
            || after
                .strip_prefix(':')
                .is_some_and(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()));
        if port_ok {
            authority.get(..=end).unwrap_or_default()
        } else {
            ""
        }
    } else {
        authority.rsplit_once(':').map_or(authority, |(h, port)| {
            if !port.is_empty() && port.bytes().all(|b| b.is_ascii_digit()) {
                h
            } else {
                ""
            }
        })
    }
}

/// Whether `raw` is `https://host[:port]` followed by `/path` where `path` is allowed, or the
/// same over `http` on a loopback host; never a query, a fragment, user info or a trailing slash.
pub(crate) fn web_address(raw: &str, path: bool) -> bool {
    let (rest, plain) = match (raw.strip_prefix("https://"), raw.strip_prefix("http://")) {
        (Some(rest), _) => (rest, false),
        (None, Some(rest)) => (rest, true),
        (None, None) => return false,
    };
    let (authority, tail) = rest.find('/').map_or((rest, ""), |at| rest.split_at(at));
    let host = authority_host(authority);
    let loopback = matches!(host, "localhost" | "127.0.0.1" | "[::1]");
    let clean = |s: &str| !s.contains(['?', '#', '@', '\\', ' ']);
    !host.is_empty()
        && clean(rest)
        && (!plain || loopback)
        && (tail.is_empty() || (path && is_path(tail)))
}

/// Whether `raw` is a path `/a/b`: no trailing slash, no empty, `.` or `..` segment.
pub(crate) fn is_path(raw: &str) -> bool {
    raw.strip_prefix('/').is_some_and(|rest| {
        rest.split('/').all(|seg| {
            !seg.is_empty()
                && seg != "."
                && seg != ".."
                && seg
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"-_.~".contains(&b))
        })
    })
}

impl Config {
    /// Reads and checks the file at `path`.
    pub(crate) fn read(path: &PathBuf) -> Result<Self, ConfigError> {
        let text = std::fs::read_to_string(path).map_err(|e| ConfigError::Read(path.clone(), e))?;
        let config: Self =
            toml::from_str(&text).map_err(|e| ConfigError::Parse(path.clone(), e))?;
        config.check().map_err(ConfigError::Invalid)?;
        Ok(config)
    }

    /// The first thing wrong with the values, if any.
    pub(crate) fn check(&self) -> Result<(), &'static str> {
        let t = &self.timing;
        let rules = [
            (
                web_address(&self.issuer, true),
                "issuer: https://host[:port][/path], or http on a loopback host",
            ),
            (!self.client.is_empty(), "client: the client id"),
            (
                web_address(&self.origin, false),
                "origin: https://host[:port], or http on a loopback host",
            ),
            (
                is_path(&self.path),
                "path: /segment[/segment], with no trailing slash",
            ),
            (
                web_address(&self.relay, true),
                "relay: https://host[:port][/path], or http on a loopback host",
            ),
            (
                self.metrics_bind.ip().is_loopback(),
                "metrics_bind: a loopback address only",
            ),
            (
                t.flow > 0 && t.profile > 0 && t.upstream > 0,
                "timing: flow, profile and upstream above zero",
            ),
            (
                t.idle > 0 && t.idle <= t.max,
                "timing: idle above zero and at most max",
            ),
        ];
        rules
            .into_iter()
            .find(|(ok, _)| !ok)
            .map_or(Ok(()), |(_, why)| Err(why))
    }
}

#[cfg(test)]
#[path = "config_tests.rs"]
mod tests;
