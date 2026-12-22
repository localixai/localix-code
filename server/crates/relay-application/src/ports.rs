//! The ports the relay's use cases take (LS-CORE-4): the wall clock and the relay's own clock,
//! randomness, the reading of an access token against a key set, the issuer's published keys,
//! whose fetch goes on without whoever asked for it, and the store of the trust logs, of the
//! enrollments kept beside them and of the account's computers (boxed futures). The cryptography
//! is the domain's own port, `relay_domain::Crypto`.

use relay_domain::{
    Bounds, Computer, DeviceId, Enrollment, Moment, Rid, Sub, Timestamp, TokenClaims,
};
use std::future::Future;
use std::pin::Pin;

/// The wall clock: what a token's `exp` and an enrollment key's `expires_at` are judged by.
pub trait Clock: Send + Sync {
    /// Now, in seconds since the epoch.
    fn now(&self) -> Timestamp;
}

/// The store could not be reached or failed, and the request cannot be served now (the interface
/// answers `503`, a socket that needs the log closes `1013`). From a write it says nothing of
/// whether the write was made: the answer alone may be what was lost.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct StoreDown;

/// A store port's answer.
pub type StoreCall<'a, T> = Pin<Box<dyn Future<Output = Result<T, StoreDown>> + Send + 'a>>;

/// An answer that is already there, for a store that holds its data in the process.
pub fn ready<'a, T: Send + 'a>(value: T) -> StoreCall<'a, T> {
    Box::pin(std::future::ready(Ok(value)))
}

/// The relay's own clock: it only goes forward, whatever the wall clock does.
pub trait Ticks: Send + Sync {
    /// Now.
    fn now(&self) -> Moment;
}

/// Unguessable bytes.
pub trait Entropy: Send + Sync {
    /// 32 fresh random bytes.
    fn bytes(&self) -> [u8; 32];
}

/// One RSA key of the issuer's JWKS.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IssuerKey {
    /// Its `kid`.
    pub kid: String,
    /// Its modulus, base64url.
    pub n: String,
    /// Its exponent, base64url.
    pub e: String,
}

/// What an access token reads as against a key set.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TokenRead {
    /// Signed by one of the keys, with these claims.
    Claims(TokenClaims),
    /// Its `kid` is none of the keys'.
    UnknownKey,
    /// Not an RS256 access token (RFC 9068 `at+jwt`), or not signed by the key it names.
    Bad,
}

/// Reads an access token.
pub trait TokenReader: Send + Sync {
    /// `token` read against `keys`.
    fn read(&self, token: &str, keys: &[IssuerKey]) -> TokenRead;
}

/// What takes the issuer's keys once they are fetched, or none when they could not be.
pub type KeysTaken = Box<dyn FnOnce(Option<Vec<IssuerKey>>) + Send>;

/// The issuer's published keys.
pub trait IssuerKeys: Send + Sync {
    /// Starts a fetch of them, discovery and then its `jwks_uri`, and returns at once. `taken` is
    /// told what came of it within a bounded while, whether or not the request it was started for
    /// is still there: nobody ends a fetch by hanging up.
    fn fetch(&self, taken: KeysTaken);
}

/// What came of writing an entry at its `seq`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Appended {
    /// It is the log's entry at that `seq` now.
    Written,
    /// Another entry holds that `seq`, or the entry before is not the one it follows: the writer
    /// lost a race and reads the log again.
    Taken,
}

/// The trust logs, one per account (docs/RELAY.md, "Trust log"), the enrollments kept beside
/// them ("Enrollment") and the account's computers ("Computers"). The store keeps the entries'
/// bytes and their hashes, each request as the domain's record, each account's bounds and a row
/// per computer; the rules are the domain's, run before a write. A request or bounds is written
/// only when the store holds the revision before it (none before the first), so of two writers
/// one is written and the other told `Taken`. A computer's row is the last write's.
pub trait TrustStore: Send + Sync {
    /// The entries of `account` after `after`, in order, at most `most`.
    fn entries(&self, account: &Sub, after: u64, most: usize) -> StoreCall<'_, Vec<Vec<u8>>>;

    /// Writes `entry`, whose hash is `hash`, at `seq` of `account`'s log, only when the log ends
    /// at `seq - 1` with an entry whose hash is `prev` (none before the genesis), in one step: the
    /// compare and the write are one transaction.
    fn append<'a>(
        &'a self,
        account: &'a Sub,
        at: Place,
        entry: &'a [u8],
    ) -> StoreCall<'a, Appended>;

    /// The request `rid`, with the account it is of: request ids are unique across accounts.
    fn enrollment<'a>(&'a self, rid: &'a Rid) -> StoreCall<'a, Option<(Sub, Enrollment)>>;

    /// The requests of `account` kept at `now`; one kept past its `kept_until` is forgotten.
    fn enrollments<'a>(
        &'a self,
        account: &'a Sub,
        now: Timestamp,
    ) -> StoreCall<'a, Vec<Enrollment>>;

    /// The bounds of `account`; revision 0 when it has none.
    fn bounds<'a>(&'a self, account: &'a Sub) -> StoreCall<'a, Bounds>;

    /// Writes `enrollment` of `account`, and `bounds` with it when given, in one transaction.
    fn put_enrollment<'a>(
        &'a self,
        account: &'a Sub,
        enrollment: &'a Enrollment,
        bounds: Option<&'a Bounds>,
    ) -> StoreCall<'a, Appended>;

    /// Writes `entry` as `append` does and `settled`, the request it finishes, in one transaction:
    /// both or neither.
    fn append_settled<'a>(
        &'a self,
        account: &'a Sub,
        at: Place,
        entry: &'a [u8],
        settled: &'a Enrollment,
    ) -> StoreCall<'a, Appended>;

    /// The computers of `account`, in no order.
    fn computers<'a>(&'a self, account: &'a Sub) -> StoreCall<'a, Vec<Computer>>;

    /// Writes `computer` of `account`, over its row when it has one, and takes the rows of
    /// `giving_way` out, in one transaction.
    fn put_computer<'a>(
        &'a self,
        account: &'a Sub,
        computer: &'a Computer,
        giving_way: &'a [DeviceId],
    ) -> StoreCall<'a, ()>;

    /// Sets `seen` of `device`'s row, when it has one.
    fn seen_computer<'a>(
        &'a self,
        account: &'a Sub,
        device: &'a DeviceId,
        seen: u64,
    ) -> StoreCall<'a, ()>;

    /// Sets `remote` of `device`'s row; whether it has one.
    fn remote_computer<'a>(
        &'a self,
        account: &'a Sub,
        device: &'a DeviceId,
        remote: bool,
    ) -> StoreCall<'a, bool>;

    /// Takes `device`'s row out, when it has one.
    fn drop_computer<'a>(&'a self, account: &'a Sub, device: &'a DeviceId) -> StoreCall<'a, ()>;
}

/// Where an entry goes: its `seq`, the hash of the entry it follows, its own hash.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Place {
    /// Its `seq`.
    pub seq: u64,
    /// The hash of the entry before it; zeros for the genesis.
    pub prev: [u8; 32],
    /// Its own hash.
    pub hash: [u8; 32],
}

#[cfg(test)]
#[path = "ports_tests.rs"]
pub(crate) mod tests;
