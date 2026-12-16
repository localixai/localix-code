//! The ports the use cases take that are not the issuer's or the relay's: the store of flows and
//! sessions (every call a boxed future, LS-CORE-2), a lease on one session's refresh token, the
//! clock, randomness, digests and the sealer. Expiry happens on use: a write purges what ended.

use core::future::Future;
use core::pin::Pin;
use session_domain::{Flow, Profile, Session, SessionId, Sid, Sub, Timestamp};

/// The store could not answer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct StoreDown;

/// A store's answer, later.
pub type StoreCall<'a, T> = Pin<Box<dyn Future<Output = Result<T, StoreDown>> + Send + 'a>>;

/// The SHA-256 of a cookie's value: what the store finds a flow or a session by.
pub type CookieDigest = [u8; 32];

/// Flows and sessions, each found by the SHA-256 of its cookie.
pub trait SessionStore: Send + Sync {
    /// Keeps `flow` under `digest`, and forgets flows that began before `cutoff`.
    fn put_flow(&self, digest: CookieDigest, flow: Flow, cutoff: Timestamp) -> StoreCall<'_, ()>;
    /// Takes the flow under `digest` out, in one step.
    fn take_flow(&self, digest: CookieDigest) -> StoreCall<'_, Option<Flow>>;
    /// Keeps `session` under `digest`, and forgets sessions unused since `idle_cutoff` or begun
    /// before `max_cutoff`.
    fn put_session(
        &self,
        digest: CookieDigest,
        session: Session,
        cutoffs: (Timestamp, Timestamp),
    ) -> StoreCall<'_, ()>;
    /// The session under `digest`.
    fn session(&self, digest: CookieDigest) -> StoreCall<'_, Option<Session>>;
    /// Marks the session `id` used at `at`.
    fn touch<'a>(&'a self, id: &'a SessionId, at: Timestamp) -> StoreCall<'a, ()>;
    /// Keeps `profile` for the session `id`, as UserInfo said it at `at`.
    fn profiled<'a>(
        &'a self,
        id: &'a SessionId,
        profile: Profile,
        at: Timestamp,
    ) -> StoreCall<'a, ()>;
    /// Forgets the session `id`.
    fn end<'a>(&'a self, id: &'a SessionId) -> StoreCall<'a, ()>;
    /// Forgets every session of the issuer's session `sid`, giving their ids.
    fn end_sid<'a>(&'a self, issuer: &'a str, sid: &'a Sid) -> StoreCall<'a, Vec<SessionId>>;
    /// Forgets every session of the account `sub`, giving their ids.
    fn end_sub<'a>(&'a self, issuer: &'a str, sub: &'a Sub) -> StoreCall<'a, Vec<SessionId>>;
    /// Holds the session `id`'s refresh token for one exchange: no other lease on it is given
    /// until this one is committed or released, in this process or another. None: it is gone.
    fn lease<'a>(&'a self, id: &'a SessionId) -> StoreCall<'a, Option<Box<dyn Lease>>>;
    /// Whether the store answers.
    fn ready(&self) -> StoreCall<'_, ()>;
}

/// One session's refresh token, held for an exchange.
pub trait Lease: Send {
    /// The sealed refresh token as stored when the lease was taken.
    fn sealed(&self) -> &[u8];
    /// Stores the rotated token, sealed, and lets the lease go.
    fn commit(self: Box<Self>, sealed: Vec<u8>) -> StoreCall<'static, ()>;
    /// Lets the lease go with nothing changed.
    fn release(self: Box<Self>) -> StoreCall<'static, ()>;
}

/// The wall clock.
pub trait Clock: Send + Sync {
    /// Now.
    fn now(&self) -> Timestamp;
}

/// The operating system's randomness.
pub trait Randomness: Send + Sync {
    /// `bytes` random bytes as base64url without padding.
    fn token(&self, bytes: usize) -> String;
    /// A new session id.
    fn session_id(&self) -> SessionId;
}

/// SHA-256 as the service uses it.
pub trait Digests: Send + Sync {
    /// The SHA-256 of `secret` (a cookie's value): what the store finds it by.
    fn digest(&self, secret: &str) -> [u8; 32];
    /// The base64url SHA-256 of `text` (a PKCE challenge, a token's digest).
    fn s256(&self, text: &str) -> String;
}

/// The refresh token sealed at rest: AES-256-GCM under the service's key, the session's id as
/// associated data, so a sealed token moved to another row does not open.
pub trait Sealer: Send + Sync {
    /// `plain` sealed for the session `id`.
    fn seal(&self, id: &SessionId, plain: &str) -> Vec<u8>;
    /// The token sealed for the session `id`; none when it does not open.
    fn open(&self, id: &SessionId, sealed: &[u8]) -> Option<String>;
}
