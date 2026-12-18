//! What goes into the sign-in machine and what comes out of it (P1): the shell turns a call, an
//! answer from the issuer, a browser at the loopback port and a written file into an [`Input`],
//! and carries out each [`Effect`]. Nothing here holds a socket, a file or a clock.

use std::fmt;

use localixd_contracts::ext::account::{
    AttemptId, AuthBeginResult, AuthHow, AuthSignOutResult, AuthSnapshot, Issuer,
};
use zeroize::Zeroize as _;

use crate::secrets::Secret;
use crate::stored::Stored;

/// What the machine is made with: whom it signs in with, and the wall clock at [`Now`] zero, so
/// an ID token's expiry is read against the moment the shell passes in (the core's `wall_ms`).
///
/// [`Now`]: localixd_contracts::time::Now
#[derive(Debug, Clone)]
pub struct Settings {
    /// The issuer (`daemon.toml`'s `[account] issuer`).
    pub issuer: Issuer,
    /// Milliseconds since the Unix epoch at `Now` zero.
    pub wall_ms: u64,
    /// The relay's address (`daemon.toml`'s `[relay] url`, `https://code.localix.ai/relay`), whose
    /// access token is kept beside the account's own; `None` with the relay off.
    pub relay: Option<String>,
    /// This run's randomness, from the system's source: each DPoP proof's `jti` is drawn from it
    /// with the proof's count and moment, so no two proofs repeat one, even of two runs that
    /// start at the same moment with the same key (`dpop::jti`).
    pub run: Seed,
}

/// A call the shell was asked, by its own number: the machine answers each once.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct CallId(pub u64);

/// A request the machine sent the issuer, numbered by the machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct HttpId(pub(crate) u64);

/// A browser's request at the loopback port, numbered by the shell, answered once.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct PageId(pub u64);

/// 32 random bytes from the system's source: every secret of one attempt (its id, PKCE's
/// verifier, `state`, `nonce`) is drawn from them. Its `Debug` shows none of it (S7).
#[derive(Clone, PartialEq, Eq)]
pub struct Seed(pub [u8; 32]);

impl Drop for Seed {
    fn drop(&mut self) {
        self.0.zeroize();
    }
}

impl fmt::Debug for Seed {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Seed(..)")
    }
}

/// A request to the issuer: a `GET` of `url`, or a form posted to it.
#[derive(Clone, PartialEq, Eq)]
pub struct Request {
    /// The address, always on the issuer's origin.
    pub url: String,
    /// The `application/x-www-form-urlencoded` body of a post; `None` for a `GET`.
    pub form: Option<String>,
    /// The `DPoP` header (RFC 9449): the proof of the daemon's key, on every request that makes
    /// or uses its grant (the device authorization, a token request, UserInfo).
    pub dpop: Option<Secret>,
    /// The access token a `GET` carries as `Authorization: DPoP` (RFC 9449 section 7.1): the
    /// UserInfo endpoint's, with its proof. Such a `GET` is answered whatever its status, as a
    /// post is.
    pub access: Option<Secret>,
}

impl fmt::Debug for Request {
    /// The address alone: a form holds a code, a verifier or a token, and so do `access` and
    /// `dpop` (S7).
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let method = if self.form.is_some() { "POST" } else { "GET" };
        write!(f, "{method} {}", self.url)
    }
}

/// The issuer's answer: its status, whatever it is, and its body.
#[derive(Clone, PartialEq, Eq)]
pub struct Response {
    /// The HTTP status.
    pub status: u16,
    /// The body, capped by the shell.
    pub body: Vec<u8>,
}

impl fmt::Debug for Response {
    /// The status and size alone: a body holds tokens (S7).
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Response({}, {} bytes)", self.status, self.body.len())
    }
}

/// What the browser is shown at the loopback port: a status, a heading and one plain line. The
/// shell draws them; the words are the machine's.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Page {
    /// The HTTP status.
    pub status: u16,
    /// What happened, in a few words.
    pub heading: &'static str,
    /// What to do now, plain.
    pub text: &'static str,
}

/// What happened, for the machine.
#[derive(Debug, Clone)]
pub enum Input {
    /// `auth/status`.
    Status(CallId),
    /// `auth/begin`, with the randomness a new attempt would draw from.
    Begin {
        /// The call.
        call: CallId,
        /// How the person signs in.
        how: AuthHow,
        /// The randomness.
        seed: Seed,
    },
    /// `auth/cancel`.
    Cancel {
        /// The call.
        call: CallId,
        /// The attempt to end.
        attempt: AttemptId,
    },
    /// `auth/signOut`.
    SignOut(CallId),
    /// The loopback port for `attempt` is open (its number), or could not be.
    Listening {
        /// The attempt.
        attempt: AttemptId,
        /// The port, or why none.
        port: Result<u16, String>,
    },
    /// A browser came to `/callback` of `attempt`'s port with these query parameters.
    Callback {
        /// The attempt whose port it came to.
        attempt: AttemptId,
        /// The request, to answer.
        page: PageId,
        /// Its query, decoded.
        params: Vec<(String, String)>,
    },
    /// The issuer answered request `id`, or it failed (the connection, TLS, the deadline).
    Http {
        /// The request.
        id: HttpId,
        /// Its answer, or why none came.
        answer: Result<Response, String>,
    },
    /// `account.json` changed on disk, read again: a sign-in another process kept (`localixd
    /// login` with no `serve` to hand it to) is taken up while this keeper is signed out.
    Kept(Result<Option<Stored>, String>),
    /// The relay refused this relay token (a 401, a 4401 close): it is renewed at once, unless
    /// a newer one is held already or a refresh is in flight.
    RelayRefused(Secret),
    /// `account.json` was written (or removed), or why not.
    Saved(Result<(), String>),
    /// The moment `next_due` named has come.
    Due,
}

/// Why a call is refused.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Refusal {
    /// `auth/begin` while signed in: sign out first.
    SignedIn,
    /// `auth/cancel` of an attempt that is not the one waiting.
    UnknownAttempt,
    /// The attempt could not start (the issuer unreachable, a broken answer): why.
    Failed(String),
}

/// A call's answer.
#[derive(Debug, Clone, PartialEq)]
pub enum Answer {
    /// `auth/status`.
    Status(Box<AuthSnapshot>),
    /// `auth/begin`: the attempt and where the person goes.
    Begun(AuthBeginResult),
    /// `auth/cancel` done.
    Cancelled,
    /// `auth/signOut` done: signed out here, and whether the issuer dropped the sign-in.
    SignedOut(AuthSignOutResult),
    /// Refused.
    Refused(Refusal),
}

/// What the machine asks of the shell.
#[derive(Debug, Clone, PartialEq)]
pub enum Effect {
    /// Answer a call.
    Answer(CallId, Answer),
    /// Send the issuer a request; its answer comes back as [`Input::Http`].
    Http(HttpId, Request),
    /// Open a loopback port for `attempt` (`127.0.0.1:0`, path `/callback`).
    Listen(AttemptId),
    /// Close `attempt`'s port, once every page is answered.
    Unlisten(AttemptId),
    /// Answer a browser's request.
    Page(PageId, Page),
    /// Write `account.json` (0600, atomically), or remove it for `None`.
    Save(Option<Stored>),
    /// Where the sign-in stands changed: tell every client (`auth/changed`).
    Changed(Box<AuthSnapshot>),
    /// The relay's access token changed: the new one, or none (signed out, a login needed). The
    /// link and the relay's client carry it from now on.
    Relay(Option<Secret>),
}
