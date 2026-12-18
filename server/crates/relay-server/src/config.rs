//! The relay's configuration file (docs/RELAY.md, "Configuration"), read strictly: an unknown
//! key, an address the relay may not serve as, a metrics address that is not loopback, or a number
//! that cannot work stops the start with a message that names it. `[store]` is required, as the
//! trust logs must live somewhere named; `[pages]` is optional (without it no page is served);
//! every limit and time has a default; times are in seconds.

mod bounds;

pub(crate) use bounds::{Limits, Timing};
use relay_domain::Address;
use serde::Deserialize;
use std::net::SocketAddr;
use std::path::PathBuf;

/// The relay's configuration.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Config {
    /// The issuer whose access tokens are taken.
    pub(crate) issuer: String,
    /// The relay's own address: the tokens' audience, the proof's binding and the prefix of its
    /// endpoints.
    pub(crate) url: String,
    /// Where the endpoints listen.
    pub(crate) bind: SocketAddr,
    /// Where `GET /metrics` listens: a loopback address.
    pub(crate) metrics_bind: SocketAddr,
    /// The client ids whose tokens are taken.
    pub(crate) clients: Vec<String>,
    /// Where the accounts' trust logs live.
    pub(crate) store: StoreConfig,
    /// The pages served, one table per pages' client, none when no page is served
    /// (docs/RELAY.md, "Pages").
    #[serde(default)]
    pub(crate) pages: Vec<PagesConfig>,
    /// MCP resources whose user tokens are admitted for listing computers and connecting to
    /// machines (docs/RELAY.md, "Configuration").
    #[serde(default)]
    pub(crate) mcp: McpConfig,
    /// Reverse-proxy IPs or CIDRs whose `X-Forwarded-For` header is trusted for guest IP limits.
    #[serde(default)]
    pub(crate) trusted_proxies: Vec<String>,
    #[serde(default)]
    pub(crate) limits: Limits,
    #[serde(default)]
    pub(crate) timing: Timing,
}

/// One `[[pages]]`: a pages' client and the origins served for it alone.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct PagesConfig {
    /// The pages' client id (`code-web`, `localix-web`), never one of `clients`.
    pub(crate) client: String,
    /// The origins served, each `https://host[:port]`, `http` on a loopback host, or the app's
    /// own page's ([`APP_PAGE`]).
    pub(crate) origins: Vec<String>,
}

/// The origin of the app's own page where the system serves a web view under a scheme of its own
/// and gives it no `https` origin (macOS). No site in a browser can have it, so serving it lets
/// in nothing a program could not ask with no `Origin` at all.
const APP_PAGE: &str = "tauri://localhost";

/// Whether no item of `items` comes twice.
fn distinct<'a>(items: impl Iterator<Item = &'a str>) -> bool {
    let mut seen = std::collections::BTreeSet::new();
    items.into_iter().all(|item| seen.insert(item))
}

impl PagesConfig {
    /// Whether the section can work: a client of its own and at least one origin, each one.
    fn holds(&self, clients: &[String]) -> bool {
        let origin =
            |o: &String| o == APP_PAGE || Address::parse(o).is_some_and(|a| a.path().is_empty());
        !self.client.is_empty()
            && !clients.contains(&self.client)
            && !self.origins.is_empty()
            && self.origins.iter().all(origin)
    }
}

/// `[mcp]`: optional MCP resource addresses admitted on read/connect endpoints.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub(crate) struct McpConfig {
    /// Resource URLs (e.g. `https://mcp.localix.ai/computer`), distinct and never the relay's url.
    pub(crate) resources: Vec<String>,
}

impl McpConfig {
    /// Whether every configured MCP resource is a distinct valid address other than `url`.
    fn holds(&self, url: &str) -> bool {
        self.resources
            .iter()
            .all(|r| r != url && Address::parse(r).is_some())
            && distinct(self.resources.iter().map(String::as_str))
    }
}

/// `[store]` (docs/RELAY.md, "Configuration").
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
    /// Postgres, through `RELAY_SERVER_DATABASE_URL`.
    Postgres,
}

/// Why the configuration cannot be used.
#[derive(Debug)]
pub(crate) enum ConfigError {
    Usage,
    Read(PathBuf, std::io::Error),
    Parse(PathBuf, toml::de::Error),
    Invalid(String),
}

impl std::fmt::Display for ConfigError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Usage => {
                write!(
                    f,
                    "usage: relay-server --config <file.toml> | relay-server migrate"
                )
            }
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
    /// `migrate`: bring the database of `RELAY_SERVER_DATABASE_OWNER_URL` to head, then stop.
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

/// Whether `raw` is a valid issuer URL: `https://host[:port][/path]`, or `http://` on a loopback
/// host (`localhost`, `127.0.0.1`, `[::1]`), with no query, fragment, userinfo or trailing slash.
fn valid_issuer(raw: &str) -> bool {
    if Address::parse(raw).is_some() {
        return true;
    }
    let Some(rest) = raw.strip_prefix("https://") else {
        return false;
    };
    if rest.contains(['?', '#', '@', '\\', ' ']) {
        return false;
    }
    let (authority, path) = rest.find('/').map_or((rest, ""), |at| rest.split_at(at));
    let host_ok = Address::parse(&format!("https://{authority}")).is_some();
    let path_ok = path.is_empty()
        || path.strip_prefix('/').is_some_and(|segs| {
            segs.split('/').all(|s| {
                !matches!(s, "" | "." | "..")
                    && s.bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"-._~".contains(&b))
            })
        });
    host_ok && path_ok
}

impl Config {
    /// Reads and checks the file at `path`.
    pub(crate) fn read(path: &PathBuf) -> Result<Self, ConfigError> {
        let text = std::fs::read_to_string(path).map_err(|e| ConfigError::Read(path.clone(), e))?;
        let config: Self =
            toml::from_str(&text).map_err(|e| ConfigError::Parse(path.clone(), e))?;
        config
            .check()
            .map_err(|why| ConfigError::Invalid(why.to_owned()))?;
        Ok(config)
    }

    /// The first thing wrong with the values, if any.
    fn check(&self) -> Result<(), &'static str> {
        let (l, t) = (&self.limits, &self.timing);
        let rules = [
            (
                Address::parse(&self.url).is_some(),
                "url: https://host[:port][/path], or http on a loopback host",
            ),
            (!self.issuer.ends_with('/'), "the issuer ends with a slash"),
            (
                valid_issuer(&self.issuer),
                "issuer: https://host[:port][/path], or http on a loopback host",
            ),
            (
                relay_http::TrustedProxies::parse(&self.trusted_proxies).is_ok(),
                "trusted_proxies: IP addresses or CIDRs only",
            ),
            (
                self.metrics_bind.ip().is_loopback(),
                "metrics_bind: a loopback address only",
            ),
            (!self.clients.is_empty(), "clients: at least one client id"),
            (
                self.pages.iter().all(|p| p.holds(&self.clients)),
                "pages: a client not in clients, and origins https://host[:port], http on a loopback host or tauri://localhost",
            ),
            (
                distinct(self.pages.iter().map(|p| p.client.as_str()))
                    && distinct(
                        self.pages
                            .iter()
                            .flat_map(|p| p.origins.iter().map(String::as_str)),
                    ),
                "pages: each client once, and each origin under one client only",
            ),
            (
                self.mcp.holds(&self.url),
                "mcp.resources: distinct https://host[:port][/path] addresses (or http loopback), never url",
            ),
            (
                l.streams_per_device > 0 && l.machines_per_account > 0,
                "limits: streams and machines above zero",
            ),
            (
                l.bytes_per_second > 0 && l.burst_bytes > 0,
                "limits: bytes per second and burst above zero",
            ),
            (
                l.max_frame_bytes > 0 && l.connections > 0,
                "limits: frame size and connections above zero",
            ),
            (
                t.ping > 0 && t.ping < t.silence,
                "timing: ping above zero and below silence",
            ),
            (
                t.proof > 0 && t.hello > 0 && t.pairing > 0,
                "timing: proof, hello and pairing above zero",
            ),
            (
                l.enroll_requests > 0 && l.enroll_requests_per_device > 0 && l.enroll_refusals > 0,
                "limits: enrollment requests, per device, and refusals above zero",
            ),
            (
                t.enroll_request > 0
                    && t.enroll_window > 0
                    && t.enroll_block > 0
                    && t.enroll_reveal > 0
                    && t.enroll_outcome > 0,
                "timing: enrollment request, window, block, reveal and outcome above zero",
            ),
            (
                t.computers_wait > 0 && l.computers_held > 0,
                "timing and limits: computers_wait and computers_held above zero",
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
