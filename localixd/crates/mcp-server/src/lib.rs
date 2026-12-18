//! Remote Streamable HTTP MCP server (`code-mcp`) for Localix Computers:
//! authenticates callers with Localix Account OAuth 2.1 tokens (RFC 9728 / RFC 9068 / DPoP),
//! lists and dials the caller's online `localixd` computers through the Localix relay with
//! end-to-end `Noise_IK` encryption, and serves all computer tools over one HTTPS endpoint.

mod auth;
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

impl AppState {
    pub(crate) fn log(&self, message: &str) {
        let _ = &self.config.resource;
        drop(writeln!(std::io::stderr(), "code-mcp: {message}"));
    }
}

pub(crate) type Shared = Arc<AppState>;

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

/// Builds the Axum router for `config` and `keys`.
pub fn build_router(config: Config, device: Arc<DeviceKey>, noise: Arc<KeyPair>) -> Router {
    let http_client = HttpClient::new(HTTP_TIMEOUT);
    let jwks = JwksCache::new(config.issuer.clone(), http_client.clone());
    let pools = AccountPools::start(
        config.relay.clone(),
        http_client,
        ServerKeys { device, noise },
    );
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
    router
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .with_state(shared)
}

/// Serves `config` on `listener` until `shutdown` resolves.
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
    let router = build_router(config, device, noise);
    axum::serve(listener, router)
        .with_graceful_shutdown(shutdown)
        .await
        .map_err(|error| format!("http serve: {error}"))
}
