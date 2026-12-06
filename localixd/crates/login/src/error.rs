//! What can go wrong here, in two kinds kept apart on purpose. [`LoginError`] is the daemon's own
//! side (a password it was given, its file, its random source) and carries its cause (P4).
//! [`Refused`] is a login a client tried that did not succeed, and says nothing about why: a
//! wrong password, a message that does not parse and a client that never knew this daemon all
//! read the same, to the client and in the log (S7), so a refusal teaches a guesser nothing.

use opaque_ke::errors::ProtocolError;

/// Why the daemon could not make, read or use its password file.
#[derive(Debug, thiserror::Error)]
pub enum LoginError {
    /// A password shorter than the rule.
    #[error("a password is at least {} characters", crate::Password::MIN_CHARS)]
    TooShort,
    /// A password longer than the rule.
    #[error("a password is at most {} bytes", crate::Password::MAX_BYTES)]
    TooLong,
    /// A password with a control character (a newline, a tab), which no person typed on purpose.
    #[error("a password has no control characters")]
    Control,
    /// The bytes are not a password file of this version.
    #[error("not a localixd password file")]
    NotAFile,
    /// OPAQUE refused a step of the daemon's own registration.
    #[error("the password could not be registered")]
    Register(#[source] ProtocolError),
    /// The system's random source failed.
    #[error("the random source failed")]
    Random(#[source] localixd_e2e::E2eError),
}

/// A login that did not succeed. It carries no reason, by design (see the module).
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("the login was refused")]
pub struct Refused;
