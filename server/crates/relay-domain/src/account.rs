//! What the relay takes from an access token: the account it names (`sub`), the client it was
//! issued to (`client_id`), and its wall-clock times. Each id is a newtype over the string it was
//! read from, so an account is never passed where a client is meant (LS-TYPE-2); time comes in as
//! a value, never read here (LS-CORE-3).

use alloc::string::String;

macro_rules! string_id {
    ($(#[$doc:meta])* $name:ident) => {
        $(#[$doc])*
        #[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
        pub struct $name(String);

        impl $name {
            /// Wraps a value read from a verified token or the configuration.
            #[must_use]
            pub fn new(value: impl Into<String>) -> Self {
                Self(value.into())
            }

            /// The value as the token carries it.
            #[must_use]
            pub fn as_str(&self) -> &str {
                &self.0
            }
        }
    };
}

string_id!(
    /// An account: the `sub` of its access tokens, opaque to the relay.
    Sub
);
string_id!(
    /// A client of the issuer: the `client_id` of an access token.
    ClientId
);

/// Seconds since the Unix epoch, on the wall clock: what a token's `exp` names.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Timestamp(u64);

impl Timestamp {
    /// The instant `secs` seconds after the epoch.
    #[must_use]
    pub const fn from_secs(secs: u64) -> Self {
        Self(secs)
    }

    /// Seconds since the epoch, as JWT claims carry them.
    #[must_use]
    pub const fn secs(self) -> u64 {
        self.0
    }

    /// Whether a deadline at `self` has passed at `now`: a deadline is gone at its own instant.
    #[must_use]
    pub fn has_passed(self, now: Self) -> bool {
        now >= self
    }
}
