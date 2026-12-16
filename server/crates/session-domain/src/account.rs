//! Who a session is for: the issuer's account (`iss`, `sub`), the issuer's session it was signed
//! into (`sid`), and the session's own id here, which names it in the store, in the log (its first
//! characters) and as the sealed refresh token's associated data.

use alloc::string::String;

/// The issuer's subject: opaque, as the issuer gives it.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Sub(String);

/// The issuer's session (an ID token's and a logout token's `sid`).
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Sid(String);

/// A session's id here: 16 random bytes as lowercase hexadecimal.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct SessionId(String);

macro_rules! text_id {
    ($ty:ident) => {
        impl $ty {
            /// The id `value`, as it came.
            #[must_use]
            pub fn new(value: impl Into<String>) -> Self {
                Self(value.into())
            }

            /// The id as text.
            #[must_use]
            pub fn as_str(&self) -> &str {
                &self.0
            }
        }
    };
}

text_id!(Sub);
text_id!(Sid);

impl SessionId {
    /// The id of 16 random bytes.
    #[must_use]
    pub fn from_bytes(bytes: [u8; 16]) -> Self {
        let mut s = String::with_capacity(32);
        for b in bytes {
            for nibble in [b >> 4, b & 0x0f] {
                s.push(char::from_digit(u32::from(nibble), 16).unwrap_or('0'));
            }
        }
        Self(s)
    }

    /// An id as a store kept it.
    #[must_use]
    pub fn restore(value: impl Into<String>) -> Self {
        Self(value.into())
    }

    /// The id as text.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// Its first 8 characters: what a log line names.
    #[must_use]
    pub fn short(&self) -> &str {
        self.0.get(..8).unwrap_or(&self.0)
    }
}

/// The account a session is for: the issuer and its subject.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Account {
    /// `iss`.
    pub issuer: String,
    /// `sub`.
    pub sub: Sub,
}
