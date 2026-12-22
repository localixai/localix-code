//! Configuration for `code-mcp`: parsed from a TOML file (`--config <path>`), validated at start
//! so broken addresses or invalid tool sets fail fast.

use std::net::SocketAddr;
use std::time::Duration;

use localixd_contracts::ext::account::Issuer;
use localixd_contracts::relay::RelayUrl;
use localixd_mcp::ToolSet;
use serde::Deserialize;

/// Default seconds a `tools/call` waits before upgrading to an SSE keepalive stream.
const DEFAULT_PATIENCE_SECS: u64 = 20;

/// Raw TOML configuration loaded from `--config <file>`.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct RawConfig {
    bind: String,
    resource: String,
    issuer: String,
    relay: String,
    #[serde(default)]
    origins: Vec<String>,
    #[serde(default = "default_patience")]
    patience_seconds: u64,
    #[serde(default)]
    tools: Option<String>,
}

const fn default_patience() -> u64 {
    DEFAULT_PATIENCE_SECS
}

/// Validated runtime configuration for `code-mcp`.
#[derive(Debug, Clone)]
pub struct Config {
    /// Socket address to listen on (e.g. `0.0.0.0:8082`).
    pub bind: SocketAddr,
    /// Public MCP resource identifier and URL (e.g. `https://mcp.localix.ai/computer`).
    pub resource: String,
    /// Public origin extracted from `resource` (e.g. `https://mcp.localix.ai`).
    pub resource_origin: String,
    /// Endpoint path extracted from `resource` (e.g. `/computer`).
    pub path: String,
    /// RFC 9728 well-known path (e.g. `/.well-known/oauth-protected-resource/computer`).
    pub metadata_path: String,
    /// Full RFC 9728 metadata URL advertised in `WWW-Authenticate`.
    pub metadata_url: String,
    /// Localix Account OIDC issuer URL (e.g. `https://id.localix.ai`).
    pub issuer: Issuer,
    /// Localix Code relay URL (e.g. `https://code.localix.ai/relay`).
    pub relay: RelayUrl,
    /// Allowed browser `Origin` headers for CORS preflight and browser requests.
    pub origins: Vec<String>,
    /// Seconds to wait for a tool call before switching to SSE keepalive.
    pub patience: Duration,
    /// Tool set exposed (`core` or `full`).
    pub tools: ToolSet,
}

impl Config {
    /// Parses and validates TOML configuration text.
    ///
    /// # Errors
    /// Returns a human-readable validation error when TOML syntax or any field is invalid.
    pub fn parse_toml(text: &str) -> Result<Self, String> {
        let raw: RawConfig = toml::from_str(text).map_err(|error| format!("config: {error}"))?;
        let bind: SocketAddr = raw
            .bind
            .parse()
            .map_err(|error| format!("config `bind` ({}): {error}", raw.bind))?;
        let issuer =
            Issuer::try_from(raw.issuer).map_err(|error| format!("config `issuer`: {error}"))?;
        let relay =
            RelayUrl::try_from(raw.relay).map_err(|error| format!("config `relay`: {error}"))?;
        let (resource, resource_origin, path) = split_resource(&raw.resource)?;
        let metadata_path = if path == "/" {
            "/.well-known/oauth-protected-resource".to_owned()
        } else {
            format!("/.well-known/oauth-protected-resource{path}")
        };
        let metadata_url = format!("{resource_origin}{metadata_path}");
        let tools = match raw.tools.as_deref().unwrap_or("core") {
            "core" => ToolSet::Core,
            "full" => ToolSet::Full,
            other => {
                return Err(format!(
                    "config `tools` must be `core` or `full` (got `{other}`)"
                ));
            }
        };
        if raw.patience_seconds == 0 || raw.patience_seconds > 300 {
            return Err("config `patience_seconds` must be between 1 and 300".to_owned());
        }
        Ok(Self {
            bind,
            resource,
            resource_origin,
            path,
            metadata_path,
            metadata_url,
            issuer,
            relay,
            origins: raw.origins,
            patience: Duration::from_secs(raw.patience_seconds),
            tools,
        })
    }

    /// Whether the resource's host is this machine itself, so nobody else is served.
    #[must_use]
    pub fn on_loopback(&self) -> bool {
        self.resource_origin
            .split_once("://")
            .is_some_and(|(_, authority)| is_loopback(authority))
    }
}

/// Validates `resource` (`https://host/path`, or `http://` on loopback) and splits it into
/// `(canonical_resource, origin, path)`.
fn split_resource(raw: &str) -> Result<(String, String, String), String> {
    let trimmed = raw.trim();
    if trimmed.contains('?') || trimmed.contains('#') {
        return Err("config `resource` must not contain query or fragment".to_owned());
    }
    let cleaned = if trimmed.ends_with('/') && trimmed.matches('/').count() > 3 {
        trimmed.trim_end_matches('/')
    } else {
        trimmed
    };
    let (scheme, rest) = cleaned
        .split_once("://")
        .ok_or_else(|| "config `resource` must be an absolute URL".to_owned())?;
    let (authority, path) = rest.find('/').map_or((rest, "/"), |at| rest.split_at(at));
    if authority.is_empty() {
        return Err("config `resource` has an empty host".to_owned());
    }
    match scheme {
        "https" => {}
        "http" if is_loopback(authority) => {}
        _ => {
            return Err(
                "config `resource` must use `https://` (or `http://` on loopback)".to_owned(),
            );
        }
    }
    let origin = format!("{scheme}://{authority}");
    let resource = if path == "/" {
        origin.clone()
    } else {
        format!("{origin}{path}")
    };
    Ok((resource, origin, path.to_owned()))
}

fn is_loopback(authority: &str) -> bool {
    let host = if let Some(bracketed) = authority.strip_prefix('[') {
        bracketed.split_once(']').map_or("", |(h, _)| h)
    } else {
        authority.split_once(':').map_or(authority, |(h, _)| h)
    };
    matches!(host, "127.0.0.1" | "::1" | "localhost")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn derives_subpath_metadata_url_per_rfc_9728() {
        let cfg = Config::parse_toml(
            r#"
            bind = "0.0.0.0:8082"
            resource = "https://mcp.localix.ai/computer"
            issuer = "https://id.localix.ai"
            relay = "https://code.localix.ai/relay"
            "#,
        )
        .unwrap();
        assert_eq!(cfg.resource, "https://mcp.localix.ai/computer");
        assert_eq!(cfg.path, "/computer");
        assert_eq!(
            cfg.metadata_path,
            "/.well-known/oauth-protected-resource/computer"
        );
        assert_eq!(
            cfg.metadata_url,
            "https://mcp.localix.ai/.well-known/oauth-protected-resource/computer"
        );
        assert_eq!(cfg.patience, Duration::from_secs(20));
    }

    #[test]
    fn rejects_non_loopback_http_resource() {
        let err = Config::parse_toml(
            r#"
            bind = "127.0.0.1:8082"
            resource = "http://mcp.example/computer"
            issuer = "https://id.localix.ai"
            relay = "https://code.localix.ai/relay"
            "#,
        )
        .unwrap_err();
        assert!(err.contains("https://"), "{err}");
    }
}
