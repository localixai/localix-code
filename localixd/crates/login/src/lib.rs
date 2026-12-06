//! A password login to the daemon, layer 1 and sans-IO (AGENTS.md R2, P1): bytes in, bytes out,
//! the randomness given by the caller ([`Random`]). One password per daemon; a client logs in
//! over any stream, with no TLS, and the password never crosses it: OPAQUE (RFC 9807), the
//! asymmetric PAKE, in opaque-ke's implementation, with the suite a browser's
//! `@serenity-kit/opaque` speaks ([`Suite`]).
//!
//! - [`Password`]: the password, parsed at the edge, wiped on drop, never printed.
//! - [`PasswordFile`]: what the daemon keeps of it, made by both halves of OPAQUE's registration
//!   run here; nothing in it equals the password.
//! - a login as typestate: [`PasswordFile::answer`] takes the client's first message and gives
//!   [`Answered`], whose [`Answered::finish`] takes its last and gives [`LoggedIn`] or
//!   [`Refused`], which says nothing about why.
//! - [`channel`]: the two directions' keys from the session key and the transcript, as e2e's
//!   sealed frames ([`LoggedIn::channel`] is the daemon's end).
//!
//! What crosses the network, and how a device then gets its token, is in
//! `site/content/docs/devices.md`, "Logging in with a password".

mod channel;
mod error;
mod file;
mod login;
mod password;
mod random;
mod suite;

pub use channel::{Side, channel};
pub use error::{LoginError, Refused};
pub use file::PasswordFile;
pub use login::{Answered, LoggedIn};
pub use password::Password;
pub use random::{Random, SEED_BYTES};
pub use suite::{ARGON2_ITERATIONS, ARGON2_MEMORY_KIB, ARGON2_PARALLELISM, Stretch, Suite};
