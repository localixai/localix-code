//! Configuration file for the unified `code-server`, parsed strictly (`deny_unknown_fields`):
//! combines the relay's and session service's settings with a single `issuer`, `bind`,
//! `metrics_bind`, and `[store]`. Secrets stay strictly in environment variables.

mod bounds;
mod checks;

pub(crate) use bounds::{Limits, RelayTiming, SessionTiming};
use checks::{distinct, is_path, valid_issuer, valid_url};
use relay_domain::{Address, DeviceId};
use relay_http::TrustedProxies;
use serde::Deserialize;
use std::net::SocketAddr;
use std::path::PathBuf;

/// Origin of the Tauri desktop app on macOS.
const APP_PAGE: &str = "tauri://localhost";

/// Unified server configuration.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Config {
    pub(crate) issuer: String,
    pub(crate) bind: SocketAddr,
    pub(crate) metrics_bind: SocketAddr,
    pub(crate) relay: RelayConfig,
    pub(crate) session: SessionConfig,
    pub(crate) store: StoreConfig,
    #[serde(default)]
    pub(crate) limits: Limits,
    #[serde(default)]
    pub(crate) relay_timing: RelayTiming,
    #[serde(default)]
    pub(crate) session_timing: SessionTiming,
}

/// `[relay]`: relay-facing configuration.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct RelayConfig {
    pub(crate) url: String,
    pub(crate) clients: Vec<String>,
    #[serde(default)]
    pub(crate) pages: Vec<PagesConfig>,
    #[serde(default)]
    pub(crate) mcp: McpConfig,
    #[serde(default)]
    pub(crate) trusted_proxies: Vec<String>,
    pub(crate) client_ip_header: Option<String>,
}

/// `[[relay.pages]]`: a page client and its served origins.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct PagesConfig {
    pub(crate) client: String,
    pub(crate) origins: Vec<String>,
}

/// `[relay.mcp]`: MCP resource addresses admitted on read/connect endpoints, and the device ids of
/// the servers behind them, which alone open streams with their tokens.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub(crate) struct McpConfig {
    pub(crate) resources: Vec<String>,
    pub(crate) devices: Vec<String>,
}

/// `[session]`: browser session configuration.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct SessionConfig {
    pub(crate) client: String,
    pub(crate) origin: String,
    pub(crate) path: String,
}

/// `[store]`: backing stores (`memory` or `postgres` with separate pools per context).
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct StoreConfig {
    pub(crate) kind: StoreKind,
    pub(crate) relay_max_connections: Option<u32>,
    pub(crate) session_max_connections: Option<u32>,
    pub(crate) acquire_timeout: Option<u64>,
}

/// Store backend kind.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum StoreKind {
    Memory,
    Postgres,
}

/// CLI command.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Command {
    Serve(PathBuf),
    Migrate,
}

/// Configuration loading error.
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
            Self::Usage => {
                write!(
                    f,
                    "usage: code-server --config <file.toml> | code-server migrate"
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

/// Parses CLI arguments.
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

impl PagesConfig {
    fn holds(&self, clients: &[String]) -> bool {
        let origin_ok = |o: &String| o == APP_PAGE || valid_url(o, false);
        !self.client.is_empty()
            && !clients.contains(&self.client)
            && !self.origins.is_empty()
            && self.origins.iter().all(origin_ok)
    }
}

impl RelayConfig {
    fn check_mcp(&self) -> Result<(), &'static str> {
        let McpConfig { resources, devices } = &self.mcp;
        let resources_ok = resources
            .iter()
            .all(|res| res != &self.url && valid_url(res, true))
            && distinct(resources.iter().map(String::as_str));
        let devices_ok = devices.iter().all(|d| DeviceId::parse(d).is_some())
            && distinct(devices.iter().map(String::as_str));
        if !resources_ok {
            Err("relay.mcp.resources: distinct valid URLs other than relay.url")
        } else if !devices_ok {
            Err("relay.mcp.devices: distinct device ids, 32 lowercase hex digits each")
        } else if !resources.is_empty() && devices.is_empty() {
            Err(
                "relay.mcp.devices: required with resources (the id each MCP server prints at start)",
            )
        } else {
            Ok(())
        }
    }

    /// The proxies in front, whose word on a guest's address is taken. The server speaks no TLS
    /// itself, so an https address is served through one, and unnamed it would stand for every
    /// guest's address.
    pub(crate) fn proxies(&self) -> Result<TrustedProxies, &'static str> {
        if self.url.starts_with("https://") && self.trusted_proxies.is_empty() {
            return Err(
                "relay.trusted_proxies: required with an https relay.url (the proxy in front)",
            );
        }
        let proxies = TrustedProxies::parse(&self.trusted_proxies)
            .map_err(|_bad| "relay.trusted_proxies: IP addresses or CIDRs only")?;
        match &self.client_ip_header {
            None => Ok(proxies),
            Some(name) => proxies
                .naming_client_in(name)
                .map_err(|_bad| "relay.client_ip_header: a header's name"),
        }
    }
}

impl Config {
    /// Reads and validates the TOML configuration at `path`.
    pub(crate) fn read(path: &PathBuf) -> Result<Self, ConfigError> {
        let text = std::fs::read_to_string(path).map_err(|e| ConfigError::Read(path.clone(), e))?;
        let config: Self =
            toml::from_str(&text).map_err(|e| ConfigError::Parse(path.clone(), e))?;
        config.check().map_err(ConfigError::Invalid)?;
        Ok(config)
    }

    fn check(&self) -> Result<(), &'static str> {
        let relay = self.check_relay();
        let session = self.check_session();
        let bounds = self.check_bounds();
        relay
            .and_then(|()| self.relay.check_mcp())
            .and_then(|()| self.relay.proxies().map(drop))
            .and(session)
            .and(bounds)
    }

    fn check_relay(&self) -> Result<(), &'static str> {
        let r = &self.relay;
        let pages_ok = r.pages.iter().all(|p| p.holds(&r.clients))
            && distinct(r.pages.iter().map(|p| p.client.as_str()))
            && distinct(
                r.pages
                    .iter()
                    .flat_map(|p| p.origins.iter().map(String::as_str)),
            );
        if !valid_issuer(&self.issuer) || self.issuer.ends_with('/') {
            return Err("issuer: https://host[:port][/path] (or http loopback), no trailing slash");
        }
        if !valid_url(&r.url, true) {
            return Err("relay.url: https://host[:port][/path] (or http loopback)");
        }
        if r.clients.is_empty() {
            return Err("relay.clients: at least one client id");
        }
        if !pages_ok {
            return Err("relay.pages: unique clients/origins, not in relay.clients");
        }
        Ok(())
    }

    fn check_session(&self) -> Result<(), &'static str> {
        let s = &self.session;
        if s.client.is_empty() {
            return Err("session.client: required");
        }
        if !valid_url(&s.origin, false) {
            return Err("session.origin: https://host[:port] (or http loopback), no path");
        }
        if !is_path(&s.path) {
            return Err("session.path: /segment[/segment], no trailing slash");
        }
        let relay_path = Address::parse(&self.relay.url).map_or_default(|a| a.path().to_owned());
        if !relay_path.is_empty() && s.path == relay_path {
            return Err("session.path must differ from relay.url's path");
        }
        Ok(())
    }

    fn check_bounds(&self) -> Result<(), &'static str> {
        let (l, rt, st) = (&self.limits, &self.relay_timing, &self.session_timing);
        if !self.metrics_bind.ip().is_loopback() {
            return Err("metrics_bind: loopback address only");
        }
        let limits_ok = l.streams_per_device > 0
            && l.machines_per_account > 0
            && l.bytes_per_second > 0
            && l.burst_bytes > 0
            && l.max_frame_bytes > 0
            && l.connections > 0
            && l.computers_held > 0
            && l.enroll_requests > 0
            && l.enroll_requests_per_device > 0
            && l.enroll_refusals > 0;
        let timings_ok = rt.ping > 0
            && rt.ping < rt.silence
            && rt.proof > 0
            && rt.hello > 0
            && rt.pairing > 0
            && rt.computers_wait > 0
            && rt.enroll_request > 0
            && rt.enroll_window > 0
            && rt.enroll_block > 0
            && rt.enroll_reveal > 0
            && rt.enroll_outcome > 0
            && st.flow > 0
            && st.profile > 0
            && st.upstream > 0
            && st.idle > 0
            && st.idle <= st.max;
        if !limits_ok || !timings_ok {
            return Err("limits and timings must be positive (ping < silence, idle <= max)");
        }
        Ok(())
    }
}

#[cfg(test)]
#[path = "config_tests.rs"]
mod tests;
