//! The issuer as the client `code-web` (docs/SESSION.md; OpenID Connect Core 1.0, RFC 6749, RFC
//! 7636, RFC 7009, RFC 8707): its discovery read on first need and kept once its `issuer` is the
//! one configured; the authorization address; the code and refresh grants with
//! `client_secret_basic`; UserInfo; revocation; and its tokens' signatures checked.

use crate::keys::{Ages, Keys, read_jwks};
use crate::trail;
use reqwest::redirect::Policy;
use reqwest::{Client, RequestBuilder, StatusCode, Url};
use session_application::{
    AuthorizeAsk, Issuer, Refreshed, TokenFailure, Tokens, UpstreamCall, UserInfo,
};
use session_domain::{IdClaims, LogoutClaims};
use session_wire::{Discovery, read_discovery, read_token_error, read_tokens, read_userinfo};
use shared_jws::{TokenKind, parse};
use std::time::Duration;
use tokio::sync::Mutex;

/// How long establishing a TCP/TLS connection to the issuer may take.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
/// The largest body accepted from the issuer (discovery, JWKS, token, UserInfo).
const MAX_BODY: usize = 256 * 1024;

/// What the issuer adapter is told.
#[derive(Clone)]
pub struct IssuerConfig {
    /// The issuer, as discovery must name it.
    pub issuer: String,
    /// This service's client id.
    pub client: String,
    /// Its secret (`SESSION_SERVER_CLIENT_SECRET`).
    pub secret: String,
    /// The exact redirect URI: `<origin><path>/callback`.
    pub redirect_uri: String,
    /// The longest a call may wait.
    pub deadline: Duration,
    /// The shortest gap between two fetches of the keys.
    pub keys_refetch: Duration,
}

impl std::fmt::Debug for IssuerConfig {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("IssuerConfig")
            .field("issuer", &self.issuer)
            .field("client", &self.client)
            .finish_non_exhaustive()
    }
}

/// The issuer over HTTPS.
pub struct HttpIssuer {
    http: Client,
    config: IssuerConfig,
    discovery: Mutex<Option<Discovery>>,
    keys: Keys,
}

impl HttpIssuer {
    /// The issuer of `config`.
    ///
    /// # Errors
    /// When the HTTP client cannot be built.
    pub fn new(config: IssuerConfig) -> Result<Self, reqwest::Error> {
        let http = Client::builder()
            .redirect(Policy::none())
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(config.deadline)
            .user_agent("localix-code-server")
            .build()?;
        Ok(Self {
            http,
            config,
            discovery: Mutex::new(None),
            keys: Keys::default(),
        })
    }

    /// The discovery document: the one kept, or read now and kept when it names our issuer.
    async fn discovery(&self) -> Option<Discovery> {
        let mut kept = self.discovery.lock().await;
        if kept.is_none() {
            let url = format!("{}/.well-known/openid-configuration", self.config.issuer);
            let read = self.good_body(self.http.get(url)).await;
            match read.and_then(|body| read_discovery(&body)) {
                Some(d) if d.issuer == self.config.issuer => *kept = Some(d),
                Some(d) => trail::other_issuer(&d.issuer),
                None => {}
            }
        }
        kept.clone()
    }

    /// The bounded body of `request`, when it answered with a success.
    async fn good_body(&self, request: RequestBuilder) -> Option<Vec<u8>> {
        let (status, body) = self.body(request).await?;
        status.is_success().then_some(body)
    }

    /// The status and bounded body of `request`; none when it did not answer or exceeded the cap.
    async fn body(&self, request: RequestBuilder) -> Option<(StatusCode, Vec<u8>)> {
        let answer = request.send().await;
        let mut response = answer.map_err(|error| trail::issuer_silent(&error)).ok()?;
        let status = response.status();
        if response
            .content_length()
            .is_some_and(|n| usize::try_from(n).map_or(true, |n| n > MAX_BODY))
        {
            trail::issuer_too_large();
            return None;
        }
        let mut out = Vec::new();
        loop {
            match response.chunk().await {
                Ok(Some(chunk)) => {
                    if out.len().saturating_add(chunk.len()) > MAX_BODY {
                        trail::issuer_too_large();
                        return None;
                    }
                    out.extend_from_slice(&chunk);
                }
                Ok(None) => return Some((status, out)),
                Err(error) => {
                    trail::issuer_broke(&error);
                    return None;
                }
            }
        }
    }

    /// The token endpoint asked with `form` as this client.
    async fn token(&self, form: Vec<(&str, &str)>) -> Refreshed {
        let endpoint = self
            .discovery()
            .await
            .ok_or(TokenFailure::Unavailable)?
            .token_endpoint;
        let request = self
            .http
            .post(endpoint)
            .basic_auth(&self.config.client, Some(&self.config.secret))
            .form(&form);
        let (status, body) = self.body(request).await.ok_or(TokenFailure::Unavailable)?;
        if status.is_success() {
            let t = read_tokens(&body).ok_or(TokenFailure::Unavailable)?;
            let exp = session_wire::payload_exp(&t.access_token);
            let gid = session_wire::payload_gid(&t.access_token);
            return Ok(Tokens {
                exp,
                gid,
                access: t.access_token,
                expires_in: t.expires_in,
                refresh: t.refresh_token,
                id_token: t.id_token,
            });
        }
        let error = read_token_error(&body);
        trail::token_refused(status.as_u16(), error.as_deref());
        Err(if error.as_deref() == Some("invalid_grant") {
            TokenFailure::Gone
        } else {
            TokenFailure::Unavailable
        })
    }

    /// The claims part of `token` when its signature is a key of the issuer's set and its header
    /// matches `expected`.
    async fn verified<'t>(&self, token: &'t str, expected: TokenKind) -> Option<&'t str> {
        let parsed = parse(token)?;
        let kid = parsed.rs256_kid(expected)?;
        let fetch = || async {
            let uri = self.discovery().await?.jwks_uri;
            read_jwks(&self.good_body(self.http.get(uri)).await?)
        };
        let ages = Ages::new(self.config.keys_refetch);
        let key = self.keys.key(kid, ages, fetch).await?;
        parsed.signed_by(&key).then_some(token)
    }

    fn authorize_url(&self, endpoint: &str, ask: &AuthorizeAsk) -> Option<String> {
        let mut url = Url::parse(endpoint).ok()?;
        {
            let mut q = url.query_pairs_mut();
            q.append_pair("response_type", "code")
                .append_pair("client_id", &self.config.client);
            q.append_pair("redirect_uri", &self.config.redirect_uri)
                .append_pair("scope", "openid email profile");
            q.append_pair("state", &ask.state)
                .append_pair("nonce", &ask.nonce);
            q.append_pair("code_challenge", &ask.challenge)
                .append_pair("code_challenge_method", "S256");
            if let Some(provider) = ask.provider {
                q.append_pair("provider", provider.as_str());
            }
            if ask.quiet {
                q.append_pair("prompt", "none");
            }
        }
        Some(url.into())
    }
}

impl Issuer for HttpIssuer {
    fn authorize(&self, ask: AuthorizeAsk) -> UpstreamCall<'_, Option<String>> {
        Box::pin(async move {
            self.authorize_url(&self.discovery().await?.authorization_endpoint, &ask)
        })
    }

    fn exchange<'a>(&'a self, code: &'a str, verifier: &'a str) -> UpstreamCall<'a, Refreshed> {
        let redirect = self.config.redirect_uri.as_str();
        Box::pin(self.token(vec![
            ("grant_type", "authorization_code"),
            ("code", code),
            ("redirect_uri", redirect),
            ("code_verifier", verifier),
        ]))
    }

    fn refresh<'a>(
        &'a self,
        refresh: &'a str,
        resource: Option<&'a str>,
    ) -> UpstreamCall<'a, Refreshed> {
        let mut form = vec![("grant_type", "refresh_token"), ("refresh_token", refresh)];
        form.extend(resource.map(|r| ("resource", r)));
        Box::pin(self.token(form))
    }

    fn userinfo<'a>(&'a self, access: &'a str) -> UpstreamCall<'a, Option<UserInfo>> {
        Box::pin(async move {
            let endpoint = self.discovery().await?.userinfo_endpoint;
            let request = self.http.get(endpoint).bearer_auth(access);
            let (sub, profile) = read_userinfo(&self.good_body(request).await?)?;
            Some(UserInfo { sub, profile })
        })
    }

    fn revoke<'a>(&'a self, refresh: &'a str) -> UpstreamCall<'a, ()> {
        Box::pin(async move {
            let Some(endpoint) = self.discovery().await.and_then(|d| d.revocation_endpoint) else {
                return;
            };
            let form = [("token", refresh), ("token_type_hint", "refresh_token")];
            let request = self
                .http
                .post(endpoint)
                .basic_auth(&self.config.client, Some(&self.config.secret))
                .form(&form);
            let _answered = self.body(request).await;
        })
    }

    fn id_claims<'a>(&'a self, token: &'a str) -> UpstreamCall<'a, Option<IdClaims>> {
        Box::pin(async move { session_wire::id_claims(self.verified(token, TokenKind::Id).await?) })
    }

    fn logout_claims<'a>(&'a self, token: &'a str) -> UpstreamCall<'a, Option<LogoutClaims>> {
        Box::pin(async move {
            session_wire::logout_claims(self.verified(token, TokenKind::Logout).await?)
        })
    }
}

#[cfg(test)]
#[path = "issuer_tests.rs"]
mod tests;
