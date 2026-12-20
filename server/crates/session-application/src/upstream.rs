//! The two services the session service calls (docs/SESSION.md): the issuer, as the client
//! `code-web` (authorization, the token endpoint, UserInfo, revocation, and the signatures of its
//! ID and logout tokens), and the relay, with the account's token for it. An answer that does not
//! come is told apart from a refusal, so a refusal ends a session and silence never does.

use core::future::Future;
use core::pin::Pin;
use session_domain::{DeviceId, IdClaims, LogoutClaims, Profile, Provider, Purpose};

/// An upstream's answer, later.
pub type UpstreamCall<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// What the authorization request carries besides the client's own parameters.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AuthorizeAsk {
    /// `state`.
    pub state: String,
    /// `nonce`.
    pub nonce: String,
    /// `code_challenge` (S256).
    pub challenge: String,
    /// `provider`, when named.
    pub provider: Option<Provider>,
    /// `prompt=none`.
    pub quiet: bool,
}

/// What the token endpoint answered.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Tokens {
    /// The access token.
    pub access: String,
    /// Its `exp`, when it could be read; else `expires_in` from now.
    pub exp: Option<u64>,
    /// The grant id (`gid`) of the access token, when present.
    pub gid: Option<String>,
    /// `expires_in`.
    pub expires_in: u64,
    /// The refresh token, rotated on every use.
    pub refresh: Option<String>,
    /// The ID token, on a code's exchange.
    pub id_token: Option<String>,
}

/// Why a refresh gave no token.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TokenFailure {
    /// The issuer refused it as gone (`invalid_grant`): the session ends.
    Gone,
    /// No answer, or one that is neither tokens nor `invalid_grant`: the session stays.
    Unavailable,
}

/// A refresh's answer.
pub type Refreshed = Result<Tokens, TokenFailure>;

/// What UserInfo said.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct UserInfo {
    /// `sub`.
    pub sub: String,
    /// The profile.
    pub profile: Profile,
}

/// The issuer, as the client this service is.
pub trait Issuer: Send + Sync {
    /// The authorization endpoint's address for `ask`; none while discovery has not been read.
    fn authorize(&self, ask: AuthorizeAsk) -> UpstreamCall<'_, Option<String>>;
    /// The tokens of `code`, exchanged with the flow's `verifier`.
    fn exchange<'a>(&'a self, code: &'a str, verifier: &'a str) -> UpstreamCall<'a, Refreshed>;
    /// New tokens by `refresh`, the access token for `resource` (none: the issuer's own).
    fn refresh<'a>(
        &'a self,
        refresh: &'a str,
        resource: Option<&'a str>,
    ) -> UpstreamCall<'a, Refreshed>;
    /// UserInfo for `access`; none when it does not answer as one.
    fn userinfo<'a>(&'a self, access: &'a str) -> UpstreamCall<'a, Option<UserInfo>>;
    /// Revokes `refresh` (RFC 7009), asked once.
    fn revoke<'a>(&'a self, refresh: &'a str) -> UpstreamCall<'a, ()>;
    /// The claims of an ID token whose signature is the issuer's.
    fn id_claims<'a>(&'a self, token: &'a str) -> UpstreamCall<'a, Option<IdClaims>>;
    /// The claims of a logout token whose signature is the issuer's.
    fn logout_claims<'a>(&'a self, token: &'a str) -> UpstreamCall<'a, Option<LogoutClaims>>;
}

/// The relay's answer.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Relayed<T> {
    /// It answered `200` with this.
    Answer(T),
    /// It answered this other status.
    Refused(u16),
    /// It did not answer, or not readably.
    Unreachable,
}

/// The account's computers as the relay answered them: their revision, and the list unless it
/// was unchanged since the revision asked for (`304`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Listed {
    /// The list's revision, as the relay named it.
    pub revision: Option<String>,
    /// The list, as it came; none when it did not change.
    pub body: Option<Vec<u8>>,
}

/// The relay, asked with the account's token for it and the page's origin.
pub trait Relay: Send + Sync {
    /// `GET /v1/machines`: its body as it came.
    fn machines<'a>(&'a self, token: &'a str) -> UpstreamCall<'a, Relayed<Vec<u8>>>;
    /// `GET /v1/log?after=<after>`: its body as it came.
    fn log<'a>(&'a self, token: &'a str, after: &'a str) -> UpstreamCall<'a, Relayed<Vec<u8>>>;
    /// `POST /v1/ticket`: the ticket and its `expires_in`.
    fn ticket<'a>(
        &'a self,
        token: &'a str,
        purpose: &'a Purpose,
    ) -> UpstreamCall<'a, Relayed<(String, u64)>>;
    /// `POST /v1/renew` for `device`: the deadline its sockets now have.
    fn renew<'a>(&'a self, token: &'a str, device: &'a DeviceId) -> UpstreamCall<'a, Relayed<u64>>;
    /// `GET /v1/computers`, or `?wait=<revision>` held until the list changes: its revision and
    /// its body as it came, or no body when unchanged.
    fn computers<'a>(
        &'a self,
        token: &'a str,
        wait: Option<&'a str>,
    ) -> UpstreamCall<'a, Relayed<Listed>>;
    /// `DELETE /v1/computers/<device>`: taken off (`204`), or the relay's other status.
    fn forget<'a>(&'a self, token: &'a str, device: &'a DeviceId) -> UpstreamCall<'a, Relayed<()>>;
}
