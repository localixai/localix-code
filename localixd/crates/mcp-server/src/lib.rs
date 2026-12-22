//! Remote Streamable HTTP MCP server (`code-mcp`) for Localix Computers:
//! authenticates callers with Localix Account OAuth 2.1 tokens (RFC 9728 / RFC 9068 / DPoP),
//! lists and dials the caller's online `localixd` computers through the Localix relay with
//! end-to-end `Noise_IK` encryption, and serves all computer tools over one HTTPS endpoint.

mod auth;
mod body;
pub mod config;
mod headers;
mod http;
mod jwks;
mod metadata;
mod relay_dial;
mod relay_pool;
mod reply;
mod stream;
mod token;

use std::future::Future;
use std::io::Write as _;
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::extract::DefaultBodyLimit;
use axum::routing::{any, get, post};
use localixd_e2e::KeyPair;
use localixd_e2e::device::DeviceKey;
use localixd_http::Client as HttpClient;
use localixd_mcp::{ServerInfo, catalog, ui_extension};
use localixd_mcp_runner::Patches;
use sha2::{Digest as _, Sha256};
use tokio::net::TcpListener;

use config::Config;
use jwks::{JwksCache, ReplayCache};
use relay_dial::ServerKeys;
use relay_pool::AccountPools;

/// Maximum HTTP request body accepted on the MCP endpoint (4 MiB, S6).
const MAX_BODY_BYTES: usize = 4 * 1024 * 1024;
/// Timeout for outbound HTTP calls to OIDC discovery, JWKS, and relay `/v1/computers`.
const HTTP_TIMEOUT: Duration = Duration::from_secs(15);

/// Shared application state held behind an `Arc` by Axum handlers.
pub(crate) struct AppState {
    pub(crate) config: Config,
    pub(crate) info: ServerInfo,
    pub(crate) jwks: JwksCache,
    pub(crate) replay: ReplayCache,
    pub(crate) pools: AccountPools,
}

pub(crate) fn log(message: &str) {
    drop(writeln!(std::io::stderr(), "code-mcp: {message}"));
}

pub(crate) type Shared = Arc<AppState>;

/// The keys `code-mcp` serves `config` with: those of `seed_hex`, the same at every start. A
/// computer knows the server by its key, and a person's revoke or narrower role holds for that key
/// alone, so a server others reach has a lasting one; only on loopback may it make one as it starts.
///
/// # Errors
/// Returns an error naming `MCP_SERVER_KEY` when a server not on loopback has no seed, and as
/// [`make_keys`].
pub fn server_keys(
    config: &Config,
    seed_hex: Option<&str>,
) -> Result<(Arc<DeviceKey>, Arc<KeyPair>), String> {
    if seed_hex.is_none() && !config.on_loopback() {
        return Err(format!(
            "MCP_SERVER_KEY is not set: {} needs a key that stays the same at every start, 64 hex \
             characters (`openssl rand -hex 32`), kept as a secret",
            config.resource
        ));
    }
    make_keys(seed_hex)
}

/// Derives or generates the server's Ed25519 relay proof key and X25519 Noise key.
///
/// # Errors
/// Returns an error if `seed_hex` is malformed or OS randomness fails.
pub fn make_keys(seed_hex: Option<&str>) -> Result<(Arc<DeviceKey>, Arc<KeyPair>), String> {
    if let Some(hex) = seed_hex {
        let seed = decode_seed_hex(hex.trim())?;
        let device = DeviceKey::from_seed(&seed);
        let mut hasher = Sha256::new();
        hasher.update(b"localix-mcp-noise-v1");
        hasher.update(seed);
        let noise_bytes: [u8; 32] = hasher.finalize().into();
        let noise = KeyPair::from_secret(&noise_bytes);
        return Ok((Arc::new(device), Arc::new(noise)));
    }
    let device = DeviceKey::generate().map_err(|error| format!("device key: {error}"))?;
    let noise = KeyPair::generate().map_err(|error| format!("noise key: {error}"))?;
    Ok((Arc::new(device), Arc::new(noise)))
}

fn decode_seed_hex(hex: &str) -> Result<[u8; 32], String> {
    let bytes = hex.as_bytes();
    if bytes.len() != 64 {
        return Err("MCP_SERVER_KEY must be 64 hex characters (32 bytes)".to_owned());
    }
    let mut out = [0_u8; 32];
    let (pairs, _) = bytes.as_chunks::<2>();
    for (idx, pair) in pairs.iter().enumerate() {
        let hi = hex_nibble(pair[0])?;
        let lo = hex_nibble(pair[1])?;
        if let Some(slot) = out.get_mut(idx) {
            *slot = (hi << 4) | lo;
        }
    }
    Ok(out)
}

fn hex_nibble(byte: u8) -> Result<u8, String> {
    match byte {
        b'0'..=b'9' => Ok(byte - b'0'),
        b'a'..=b'f' => Ok(byte - b'a' + 10),
        b'A'..=b'F' => Ok(byte - b'A' + 10),
        _ => Err("MCP_SERVER_KEY contains a non-hex character".to_owned()),
    }
}

/// The Axum router for `config` and its keys, and the patches its requests start.
fn build_router(config: Config, device: Arc<DeviceKey>, noise: Arc<KeyPair>) -> (Router, Patches) {
    let http_client = HttpClient::new(HTTP_TIMEOUT);
    let jwks = JwksCache::new(config.issuer.clone(), http_client.clone());
    let pools = AccountPools::start(
        config.relay.clone(),
        http_client,
        ServerKeys { device, noise },
    );
    let patches = pools.patches().clone();
    let extensions = match config.tools {
        localixd_mcp::ToolSet::Core => Vec::new(),
        localixd_mcp::ToolSet::Full => vec![ui_extension()],
    };
    let info = ServerInfo {
        name: "localix-computer",
        title: "Localix Computer",
        version: env!("CARGO_PKG_VERSION"),
        instructions: catalog::instructions(config.tools, true),
        has_resources: true,
        extensions,
    };
    let path = config.path.clone();
    let metadata_path = config.metadata_path.clone();
    let shared: Shared = Arc::new(AppState {
        config,
        info,
        jwks,
        replay: ReplayCache::new(),
        pools,
    });
    let mut router = Router::new()
        .route("/ready", get(metadata::ready))
        .route(
            "/.well-known/oauth-protected-resource",
            get(metadata::document),
        )
        .route(&path, post(http::post).fallback(any(http::not_allowed)));
    if metadata_path != "/.well-known/oauth-protected-resource" {
        router = router.route(&metadata_path, get(metadata::document));
    }
    let router = router
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .with_state(shared);
    (router, patches)
}

/// Serves `config` on `listener` until `shutdown` resolves and the patches under way have ended.
///
/// # Errors
/// Returns an error if the HTTP server fails to serve.
pub async fn serve(
    config: Config,
    device: Arc<DeviceKey>,
    noise: Arc<KeyPair>,
    listener: TcpListener,
    shutdown: impl Future<Output = ()> + Send + 'static,
) -> Result<(), String> {
    let (router, patches) = build_router(config, device, noise);
    let served = axum::serve(listener, router)
        .with_graceful_shutdown(shutdown)
        .await;
    // A patch whose request was dropped still changes files: the process ends after it.
    patches.ended().await;
    served.map_err(|error| format!("http serve: {error}"))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "test code")]
mod tests {
    use super::server_keys;
    use crate::config::Config;

    fn config(resource: &str) -> Config {
        Config::parse_toml(&format!(
            r#"
            bind = "0.0.0.0:8082"
            resource = "{resource}"
            issuer = "https://id.localix.ai"
            relay = "https://code.localix.ai/relay"
            "#
        ))
        .unwrap()
    }

    #[test]
    fn a_public_server_starts_only_with_a_key_of_its_own() {
        let public = config("https://mcp.localix.ai/computer");
        let refused = server_keys(&public, None)
            .map(|(device, _noise)| device.id())
            .unwrap_err();
        assert!(refused.contains("MCP_SERVER_KEY"), "{refused}");
        assert!(refused.contains("64 hex characters"), "{refused}");
        assert!(server_keys(&public, Some("")).is_err(), "an empty key");
    }

    #[test]
    fn one_key_is_one_device_at_every_start() {
        let public = config("https://mcp.localix.ai/computer");
        let seed = "0123456789abcdef".repeat(4);
        let [first, second] = [(); 2].map(|()| server_keys(&public, Some(&seed)).unwrap());
        assert_eq!(first.0.id(), second.0.id());
        assert_eq!(first.1.public(), second.1.public());
    }

    #[test]
    fn a_server_on_loopback_may_make_its_keys_as_it_starts() {
        for resource in ["http://127.0.0.1:8082/computer", "http://[::1]:8082/mcp"] {
            assert!(server_keys(&config(resource), None).is_ok(), "{resource}");
        }
    }
}
