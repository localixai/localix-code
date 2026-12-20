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
    /// Forgets the session `id`, recording a durable revocation at `at`.
    fn end<'a>(&'a self, id: &'a SessionId) -> StoreCall<'a, Option<Revoked>>;
    /// Forgets every session of the issuer's session `sid`, recording revocations at `at`.
    fn end_sid<'a>(&'a self, issuer: &'a str, sid: &'a Sid) -> StoreCall<'a, Vec<Revoked>>;
    /// Forgets every session of the account `sub`, recording revocations at `at`.
    fn end_sub<'a>(&'a self, issuer: &'a str, sub: &'a Sub) -> StoreCall<'a, Vec<Revoked>>;
    /// Records the back-channel logout token `jti` of `issuer` as seen until `until`; whether it
    /// was not seen (or its last sighting ended) before `now`. Shared by every process.
    fn first_sight<'a>(
        &'a self,
        issuer: &'a str,
        jti: &'a str,
        times: (Timestamp, Timestamp),
    ) -> StoreCall<'a, bool>;
    /// Atomically acquires a cross-process refresh lease on session `id` owned by `owner` until
    /// `until` (evaluated against `now`). No database transaction is held while refreshing.
    fn lease<'a>(
        &'a self,
        id: &'a SessionId,
        owner: &'a str,
        now: Timestamp,
        until: Timestamp,
    ) -> StoreCall<'a, LeaseResult>;
    /// Whether the store answers.
    fn ready(&self) -> StoreCall<'_, ()>;
}

/// A session that ended, carrying enough information to revoke its open WebSockets.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Revoked {
    /// The ended session's id.
    pub id: SessionId,
    /// The account subject.
    pub sub: Sub,
    /// SHA-256 digest of the session's `gid`, if a relay token was issued for it.
    pub grant_digest: Option<[u8; 32]>,
}

/// Outcome of trying to acquire a session's refresh lease.
pub enum LeaseResult {
    /// The caller now holds the lease.
    Acquired(Box<dyn Lease>),
    /// Another worker currently holds an unexpired lease on this session.
    Busy,
    /// The session no longer exists.
    Gone,
}

/// Hook notified synchronously after sessions end, so an in-process relay closes their sockets.
pub trait SessionEvents: Send + Sync {
    /// Called with every session ended by sign-out, back-channel logout, or `invalid_grant`.
    fn revoked(&self, _events: &[Revoked]) {}
}

/// No-op [`SessionEvents`] used when no relay shares the process.
#[derive(Clone, Copy, Debug, Default)]
pub struct NoEvents;

impl SessionEvents for NoEvents {}

/// One session's refresh token, held for an exchange. Every write is fenced by the lease: a
/// worker whose lease another took over writes nothing.
pub trait Lease: Send {
    /// The sealed refresh token as stored when the lease was taken.
    fn sealed(&self) -> &[u8];
    /// Stores the rotated token, sealed, with the digest of the relay grant (`gid`) when the
    /// exchange named one; `StoreDown` when the lease was lost. The answer holds the lease's
    /// local single-flight until it drops, so the caller publishes the fresh token to waiters
    /// only after the write held.
    fn commit(
        self: Box<Self>,
        sealed: Vec<u8>,
        grant: Option<[u8; 32]>,
    ) -> StoreCall<'static, Settled>;
    /// Ends the session while the lease is still held (the issuer refused it as gone), recording
    /// its revocation at `at`; none when the lease was lost or the session already ended.
    fn forget(self: Box<Self>) -> StoreCall<'static, Option<Revoked>>;
    /// Lets the lease go with nothing changed.
    fn release(self: Box<Self>) -> StoreCall<'static, ()>;
}

/// What a committed lease leaves held until dropped: the adapter's local single-flight.
pub type Settled = Box<dyn Send>;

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
