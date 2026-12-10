//! What the account family asks of the shell's keeper of the sign-in (`localixd-account`'s
//! machine, `account.json`), and what it hears back. The sign-in is the keeper's alone; the core
//! routes a client's call to it and its answer back, and tells every client where the sign-in
//! stands as the keeper reports it ([`Input::AccountChanged`](crate::Input::AccountChanged)).

use localixd_contracts::ext::account::{
    AttemptId, AuthBeginResult, AuthHow, AuthSignOutResult, AuthSnapshot,
};
use localixd_contracts::ext::machines::{MachineId, MachinesListResult, MachinesPairResult};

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
    /// `_ai.localix/machines/pair`: one machine paired by the code its `devices add` showed.
    Pair {
        /// The machine.
        device: MachineId,
        /// The code, as the person typed it (the shell reads it).
        code: String,
    },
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
    /// A machine paired and its key pinned.
    Paired(Box<MachinesPairResult>),
    /// A machines call that cannot be made as things stand (not signed in, the relay off, the
    /// machine not online, a code it did not take): `-32600` with these words.
    Refused(String),
    /// A machines call whose params are not usable (a code that is not one): `-32602` with
    /// these words.
    Unusable(String),
    /// The attempt could not start, or no keeper runs (`acp --embedded`): `-32603` with these
    /// words.
    Failed(String),
}
