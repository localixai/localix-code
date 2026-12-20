//! The issuer the rig's server trusts: discovery and JWKS on loopback, the test kit's fixed key,
//! and the access tokens it mints for machines (`localixd`) and pages (`code-web`).

use axum::Router;
use axum::http::header::CONTENT_TYPE;
use axum::routing::get;
use relay_testkit::TestIssuer;
use serde_json::{Value, json};
use std::net::SocketAddr;
use std::sync::Arc;

/// A machine's client, as the server's `relay.clients` names it.
pub(crate) const MACHINE: &str = "localixd";
/// The pages' client, as `[[relay.pages]]` names it.
pub(crate) const PAGES: &str = "code-web";

/// The issuer: its address and the key it signs with.
pub(crate) struct Issuer {
    /// `http://127.0.0.1:<port>`.
    pub(crate) url: String,
    signer: TestIssuer,
}

impl Issuer {
    /// Serves discovery and the JWKS on a free loopback port.
    pub(crate) async fn start() -> std::io::Result<Arc<Self>> {
        let listener = tokio::net::TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], 0))).await?;
        let url = format!("http://{}", listener.local_addr()?);
        let issuer = Arc::new(Self {
            url: url.clone(),
            signer: TestIssuer::new(0),
        });
        let discovery = json!({
            "issuer": url,
            "jwks_uri": format!("{url}/jwks"),
            "authorization_endpoint": format!("{url}/authorize"),
            "token_endpoint": format!("{url}/token"),
            "userinfo_endpoint": format!("{url}/userinfo"),
            "end_session_endpoint": format!("{url}/logout"),
        });
        let keys: Vec<Value> = issuer
            .signer
            .keys()
            .into_iter()
            .map(|k| json!({"kty": "RSA", "alg": "RS256", "use": "sig", "kid": k.kid, "n": k.n, "e": k.e}))
            .collect();
        let jwks = json!({ "keys": keys }).to_string();
        let discovery = discovery.to_string();
        let router = Router::new()
            .route(
                "/.well-known/openid-configuration",
                get(move || async move { ([(CONTENT_TYPE, "application/json")], discovery) }),
            )
            .route(
                "/jwks",
                get(move || async move { ([(CONTENT_TYPE, "application/json")], jwks) }),
            );
        tokio::spawn(async move { axum::serve(listener, router).await });
        Ok(issuer)
    }

    /// An access token of `client` for the account `sub` at the relay `audience`, living an hour
    /// from `now` (unix seconds).
    pub(crate) fn token(&self, (audience, client): (&str, &str), sub: &str, now: u64) -> String {
        let claims = json!({
            "iss": self.url, "aud": audience, "scope": "openid", "sub": sub,
            "client_id": client, "iat": now, "exp": now + 3600, "jti": format!("{sub}-{client}"),
        });
        self.signer.sign("at+jwt", &claims)
    }
}
