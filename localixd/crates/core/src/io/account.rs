//! What the account family asks of the shell's keeper of the sign-in (`localixd-account`'s
//! machine, `account.json`), and what it hears back. The sign-in is the keeper's alone; the core
//! routes a client's call to it and its answer back, and tells every client where the sign-in
//! stands as the keeper reports it ([`Input::AccountChanged`](crate::Input::AccountChanged)).

use localixd_contracts::ext::account::{
    AttemptId, AuthBeginResult, AuthHow, AuthSignOutResult, AuthSnapshot,
};
use localixd_contracts::ext::machines::{MachineId, MachinesListResult};
use localixd_contracts::ext::roles::RoleGrant;
use localixd_contracts::ext::trust::{
    RequestId, TrustApproveResult, TrustEnrollKeyResult, TrustRequestsResult, TrustState,
};

/// One call to the keeper, answered by [`Input::Account`](crate::Input::Account).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AccountAsk {
    /// `_ai.localix/auth/status`.
    Status,
    /// `_ai.localix/auth/begin`.
    Begin(AuthHow),
    /// `_ai.localix/auth/cancel`.
    Cancel(AttemptId),
    /// `_ai.localix/auth/signOut`.
    SignOut,
    /// `_ai.localix/machines/list`: the account's machines, as the relay has them now.
    Machines,
    /// `_ai.localix/remote/set`: remote access on (`true`) or off, asked from this machine.
    Remote(bool),
    /// `_ai.localix/trust/*`: the account's trust log (`docs/trust.md`).
    Trust(TrustAsk),
}

/// One call of the account's trust log.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TrustAsk {
    /// `_ai.localix/trust/state`.
    State,
    /// `_ai.localix/trust/requests`: the requests waiting, each new one answered as it is shown.
    Requests,
    /// `_ai.localix/trust/approve`.
    Approve {
        /// The code, as the person typed it (the shell reads it).
        code: String,
        /// The request; `None` matches the code among every request ready.
        rid: Option<RequestId>,
        /// The new device's role on this machine, written once it is in the log.
        grant: Option<Box<RoleGrant>>,
    },
    /// `_ai.localix/trust/deny`.
    Deny(RequestId),
    /// `_ai.localix/trust/remove`.
    Remove(MachineId),
    /// `_ai.localix/trust/rename`.
    Rename {
        /// The device.
        device: MachineId,
        /// Its new name, as given (the shell holds it to the log's rule).
        name: String,
    },
    /// `_ai.localix/trust/join`.
    Join {
        /// An enrolment key, `lxe_…`, as given.
        enroll_key: Option<String>,
    },
    /// `_ai.localix/trust/enrollKey`.
    EnrollKey {
        /// What it is for, as given.
        label: String,
        /// How long it may be used, in seconds, when said.
        ttl_seconds: Option<u64>,
    },
    /// `_ai.localix/trust/reset`.
    Reset,
}

/// The keeper's answer to an [`AccountAsk`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AccountAnswer {
    /// Where the sign-in stands.
    Status(Box<AuthSnapshot>),
    /// An attempt waits for the person.
    Begun(Box<AuthBeginResult>),
    /// The attempt ended.
    Cancelled,
    /// Signed out here; whether the issuer revoked the sign-in too.
    SignedOut(AuthSignOutResult),
    /// `auth/begin` while signed in: `-32600`.
    SignedIn,
    /// `auth/cancel` of an attempt not waiting: `-32602`.
    UnknownAttempt,
    /// The account's machines online, this one left out.
    Machines(Box<MachinesListResult>),
    /// The trust log as it is now.
    Trust(Box<TrustState>),
    /// The requests to join waiting on this device.
    Requests(Box<TrustRequestsResult>),
    /// An enrolment key made, shown once.
    EnrollKey(Box<TrustEnrollKeyResult>),
    /// Done, with nothing to answer.
    Done,
    /// A device joined the log (`_ai.localix/trust/approve`): which, and whether its role here
    /// was kept.
    Approved(Box<TrustApproveResult>),
    /// A machines or trust call that cannot be made as things stand (not signed in, the relay
    /// off, no such request, a code that matches none): `-32600` with these words.
    Refused(String),
    /// A call whose params are not usable (a code that is not six digits, a name too long):
    /// `-32602` with these words.
    Unusable(String),
    /// The attempt could not start, or no keeper runs (`acp --embedded`): `-32603` with these
    /// words.
    Failed(String),
}
