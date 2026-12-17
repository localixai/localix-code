//! The person's Localix Account on this machine (`docs/account.md`): `_ai.localix/auth/status`,
//! `begin`, `cancel` and `signOut`, `_ai.localix/auth/changed`, the account's other machines
//! through the relay (`_ai.localix/machines/list`, `docs/link.md`) and its trust log
//! (`_ai.localix/trust/*`, [`trust`], `docs/trust.md`). The sign-in is the shell's
//! keeper's (`localixd-account`, one per daemon, so every client sees one sign-in): each call is
//! handed to it ([`Effect::Account`]) and its answer comes back ([`Input::Account`]); every change
//! it reports ([`Input::AccountChanged`]) is told to every client that said `initialize` and
//! speaks the extension. The gate has already asked `account.manage` of a begin, a cancel and a
//! sign-out (their rows), and `devices.manage` of every trust call; any device may read where
//! the sign-in stands, but the address and the code of an attempt that waits reach only a device
//! allowed `account.manage` (`seen_by`): whoever opens them signs the machine in. A client that
//! leaves ends no attempt: the person may finish it in the browser all the same.
//!
//! [`Effect::Account`]: crate::Effect::Account
//! [`Input::Account`]: crate::Input::Account
//! [`Input::AccountChanged`]: crate::Input::AccountChanged

use localixd_contracts::access::{Capability, Decision, RefusalReason};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::Bare;
use localixd_contracts::ext::account::{AuthBeginParams, AuthCancelParams, AuthSnapshot};
use localixd_contracts::ext::notifications::{AuthChangedNote, Notify};
use localixd_contracts::ext::remote::RemoteSetParams;
use localixd_contracts::ext::trust::{TrustRequestNote, TrustState};
use localixd_contracts::ids::DeviceId;
use serde_json::{Value, json};

use crate::access::refusal;
use crate::access::touches::{Touched, Touches};
use crate::io::{AccountAnswer, AccountAsk};
use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::route::{Family, Parsed, params};
use crate::world::Dest;
use crate::{ConnId, Effect, HarnessConn, World};

mod trust;

/// A client's request of the account.
#[derive(Debug, PartialEq)]
pub enum Call {
    /// `_ai.localix/auth/status`.
    Status(Bare),
    /// `_ai.localix/auth/begin`.
    Begin(AuthBeginParams),
    /// `_ai.localix/auth/cancel`.
    Cancel(AuthCancelParams),
    /// `_ai.localix/auth/signOut`.
    SignOut(Bare),
    /// `_ai.localix/machines/list`.
    Machines(Bare),
    /// `_ai.localix/remote/set`.
    Remote(RemoteSetParams),
    /// `_ai.localix/trust/*`.
    Trust(trust::Call),
}

impl Family for Call {
    fn parse(method: &str, given: Value) -> Parsed<Self> {
        Parsed::Mine(match method {
            "_ai.localix/auth/status" => params(given).map(Self::Status),
            "_ai.localix/auth/begin" => params(given).map(Self::Begin),
            "_ai.localix/auth/cancel" => params(given).map(Self::Cancel),
            "_ai.localix/auth/signOut" => params(given).map(Self::SignOut),
            "_ai.localix/machines/list" => params(given).map(Self::Machines),
            "_ai.localix/remote/set" => params(given).map(Self::Remote),
            _ => {
                return match trust::Call::parse(method, given) {
                    Parsed::Mine(call) => Parsed::Mine(call.map(Self::Trust)),
                    Parsed::Other(given) => Parsed::Other(given),
                };
            }
        })
    }

    fn method(&self) -> &'static str {
        match self {
            Self::Status(_) => "_ai.localix/auth/status",
            Self::Begin(_) => "_ai.localix/auth/begin",
            Self::Cancel(_) => "_ai.localix/auth/cancel",
            Self::SignOut(_) => "_ai.localix/auth/signOut",
            Self::Machines(_) => "_ai.localix/machines/list",
            Self::Remote(_) => "_ai.localix/remote/set",
            Self::Trust(call) => call.method(),
        }
    }
}

/// The account names nothing the gate reads: `account.manage` is the device's.
impl Touches for Call {
    fn touches(&self) -> Touched<'_> {
        match self {
            Self::Status(_)
            | Self::Begin(_)
            | Self::Cancel(_)
            | Self::SignOut(_)
            | Self::Machines(_)
            | Self::Remote(_)
            | Self::Trust(_) => Touched::NOTHING,
        }
    }
}

/// A call waiting for the keeper's answer: whom to answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Waiting(Caller);

/// The account family: it keeps nothing; the keeper holds the sign-in.
#[derive(Debug, Default)]
pub struct Account;

impl Account {
    /// The keeper's answer to a call.
    pub(crate) fn back(world: &mut World, waiting: Waiting, answer: AccountAnswer) {
        let Waiting(from) = waiting;
        let error = |code: i32, why: &str, words: String| {
            Err(Error::new(code, format!("{why}: {words}")).data(json!({ "reason": words })))
        };
        match answer {
            AccountAnswer::Status(snapshot) => {
                let seen = seen_by(world, from.conn, *snapshot);
                world.answer_with(from.conn, from.req, &seen);
            }
            AccountAnswer::Begun(begun) => world.answer_with(from.conn, from.req, &*begun),
            AccountAnswer::Cancelled | AccountAnswer::Done => {
                world.answer_with(from.conn, from.req, &Bare::default());
            }
            AccountAnswer::SignedOut(done) => world.answer_with(from.conn, from.req, &done),
            AccountAnswer::SignedIn => {
                let words = "already signed in; sign out first".to_owned();
                world.answer(from.conn, from.req, error(-32600, "Invalid request", words));
            }
            AccountAnswer::UnknownAttempt => {
                let words = "no such sign-in attempt waits".to_owned();
                world.answer(from.conn, from.req, error(-32602, "Invalid params", words));
            }
            AccountAnswer::Machines(list) => world.answer_with(from.conn, from.req, &*list),
            AccountAnswer::Trust(state) => world.answer_with(from.conn, from.req, &*state),
            AccountAnswer::Requests(requests) => {
                world.answer_with(from.conn, from.req, &*requests);
            }
            AccountAnswer::EnrollKey(key) => world.answer_with(from.conn, from.req, &*key),
            AccountAnswer::Approved(joined) => world.answer_with(from.conn, from.req, &*joined),
            AccountAnswer::Refused(words) => {
                world.answer(from.conn, from.req, error(-32600, "Invalid request", words));
            }
            AccountAnswer::Unusable(words) => {
                world.answer(from.conn, from.req, error(-32602, "Invalid params", words));
            }
            AccountAnswer::Failed(words) => {
                world.answer(from.conn, from.req, error(-32603, "Internal error", words));
            }
        }
    }

    /// The keeper's report of where the sign-in stands, told to every client; a device that may
    /// not manage the account hears it without the attempt that waits.
    pub(crate) fn changed(world: &mut World, snapshot: &AuthSnapshot) {
        let Ok(whole) = world.serialized(snapshot) else {
            return;
        };
        let Ok(state) = world.serialized(&without_attempt(snapshot.clone())) else {
            return;
        };
        let hearers: Vec<(ConnId, bool)> = (world.peers().iter())
            .filter(|(_, peer)| peer.initialized())
            .map(|(conn, _)| (conn, manages(world, conn)))
            .collect();
        for (conn, manager) in hearers {
            let params = if manager { &whole } else { &state };
            world.notify(conn, AuthChangedNote::NAME, params.clone());
        }
    }
}

impl Account {
    /// The trust keeper's report of a changed log, told to the clients that manage devices.
    pub(crate) fn trust_changed(world: &mut World, state: &TrustState) {
        trust::changed(world, state);
    }

    /// The trust keeper's report of a step of an enrolment, told to the same clients.
    pub(crate) fn trust_request(world: &mut World, note: &TrustRequestNote) {
        trust::request(world, note);
    }
}

/// Whether `conn` is a client on this machine: the socket's or the embedded bridge's `local`.
/// Remote access is that machine's own switch (`docs/link.md`, "Remote access").
fn at_this_machine(world: &World, conn: ConnId) -> bool {
    (world.peers().get(conn)).is_some_and(|peer| peer.grant().device == DeviceId::local())
}

/// Whether the device of `conn` may manage the account (start, end or cancel a sign-in).
fn manages(world: &World, conn: ConnId) -> bool {
    (world.peers().get(conn))
        .is_some_and(|peer| peer.grant().decisions.of(Capability::AccountManage) == Decision::Allow)
}

/// `snapshot` as `conn` may read it: whole for a device that manages the account; for any
/// other, where the sign-in stands and as whom, without the attempt that waits. Its address and
/// device code sign this machine in for whoever opens them first (S1).
fn seen_by(world: &World, conn: ConnId, snapshot: AuthSnapshot) -> AuthSnapshot {
    if manages(world, conn) {
        snapshot
    } else {
        without_attempt(snapshot)
    }
}

/// `snapshot` with no attempt: `signingIn` says one waits, nothing says where.
fn without_attempt(snapshot: AuthSnapshot) -> AuthSnapshot {
    AuthSnapshot {
        attempt: None,
        ..snapshot
    }
}

impl Machine for Account {
    type Call = Call;
    type Note = machine::Unfilled;
    type Waiting = Waiting;
    type Due = machine::Unfilled;
    type HarnessCall = machine::Unfilled;
    type HarnessNote = machine::Unfilled;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        // Remote access is the computer's own switch: a device that came through the relay
        // would end its own way in (S1, `docs/link.md`, "Remote access").
        if matches!(call, Call::Remote(_)) && !at_this_machine(world, from.conn) {
            let refused = refusal(RefusalReason::NotHere, Some(Capability::AccountManage));
            world.answer(from.conn, from.req, Err(refused));
            return;
        }
        let ask = match call {
            Call::Status(_) => AccountAsk::Status,
            Call::Begin(begin) => AccountAsk::Begin(begin.how),
            Call::Cancel(cancel) => AccountAsk::Cancel(cancel.attempt_id),
            Call::SignOut(_) => AccountAsk::SignOut,
            Call::Machines(_) => AccountAsk::Machines,
            Call::Remote(set) => AccountAsk::Remote(set.on),
            Call::Trust(call) => AccountAsk::Trust(call.ask()),
        };
        let asked = world.ask(machine::Waiting::Account(Waiting(from)), Dest::Machine);
        world.out.push(Effect::Account(asked, ask));
    }

    fn note(&mut self, _world: &mut World, _conn: ConnId, _note: machine::Unfilled) {}

    fn harness_call(&mut self, _world: &mut World, _from: HarnessCaller, _: machine::Unfilled) {}

    fn harness_note(&mut self, _world: &mut World, _conn: HarnessConn, _: machine::Unfilled) {}

    /// Only [`Input::Account`](crate::Input::Account) answers a call of the account's.
    fn answered(&mut self, _world: &mut World, _waiting: Waiting, _reply: Reply) {}

    fn due(&mut self, _world: &mut World, _due: machine::Unfilled) {}

    fn event(&mut self, _world: &mut World, _event: &machine::Event) {}

    fn closed(&mut self, _world: &mut World, _conn: ConnId) {}
}
