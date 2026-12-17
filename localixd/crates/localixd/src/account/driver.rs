//! The keeper's loop: one task owns the sign-in machine and feeds it what happened, a call, an
//! answer from the issuer, a browser at the loopback port or the due moment, then carries out
//! each effect in order. A write of `account.json` is waited for before the next effect, so the
//! file is written in the order asked and a change is told only once what it rests on is kept.

use std::collections::{BTreeMap, VecDeque};

use localixd_account::secrets::Secret;
use localixd_account::{Account, Answer, CallId, Effect, Input, Page, PageId, Refusal};
use localixd_contracts::ext::account::{AttemptId, AuthSnapshot};
use localixd_contracts::time::Now;
use localixd_core::{AccountAnswer, AccountAsk, Level, Log};
use tokio::sync::{mpsc, oneshot, watch};
use tokio::task::AbortHandle;
use tokio::time::Instant;

use super::wire::{Back, Mail, Wire};
use crate::log::Logger;

/// The mail the wire's tasks may have waiting at once: more wait for room (S6).
const INBOX: usize = 32;

/// What a machines call is told by a keeper with no relay client beside it.
const NO_RELAY: &str = "the account's machines, devices and remote access are reached \
     through localixd serve: start it";

/// A call of the keeper, and where its answer goes.
#[derive(Debug)]
pub(super) struct Ask {
    /// The call.
    pub(super) call: AccountAsk,
    /// Where its answer goes.
    pub(super) reply: oneshot::Sender<AccountAnswer>,
}

/// The keeper's clock: the machine's `Now` counts from the keeper's start, and the wall clock
/// at that start reads an ID token's expiry (as the core's `Boot.wall_ms`).
#[derive(Debug, Clone, Copy)]
pub(super) struct Clock {
    started: Instant,
    wall_ms: u64,
}

impl Clock {
    /// The clock from now, on the system's wall clock.
    pub(super) fn start() -> Self {
        let wall_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |since| {
                u64::try_from(since.as_millis()).unwrap_or(u64::MAX)
            });
        Self::at(wall_ms)
    }

    /// The clock from now, its wall reading `wall_ms` (the simulation's).
    pub(super) fn at(wall_ms: u64) -> Self {
        Self {
            started: Instant::now(),
            wall_ms,
        }
    }

    /// The wall clock at the start, in milliseconds since the Unix epoch.
    pub(super) const fn wall_ms(self) -> u64 {
        self.wall_ms
    }

    /// The machine's moment now.
    pub(super) fn now(self) -> Now {
        let since = self.started.elapsed().as_millis();
        Now::from_millis(u64::try_from(since).unwrap_or(u64::MAX))
    }

    /// The instant of the machine's moment `at`.
    fn instant(self, at: Now) -> Instant {
        self.started + std::time::Duration::from_millis(at.as_millis())
    }
}

/// Where the keeper tells what changed: where the sign-in stands, and the relay's token (`None`
/// while there is none: signed out, or not refreshed yet).
pub(super) struct Told {
    pub(super) snapshot: watch::Sender<AuthSnapshot>,
    pub(super) relay: watch::Sender<Option<Secret>>,
}

/// What the loop keeps besides the machine: the calls and pages waiting for their answers, and
/// the open loopback ports.
struct Desk {
    calls: BTreeMap<CallId, oneshot::Sender<AccountAnswer>>,
    pages: BTreeMap<PageId, oneshot::Sender<Page>>,
    ports: BTreeMap<AttemptId, AbortHandle>,
    next: u64,
    clock: Clock,
    log: Logger,
}

/// What the keeper hears besides its wire: the calls, the relay's refusals of its token, and
/// `account.json` changed on disk.
pub(super) struct Heard {
    pub(super) asks: mpsc::Receiver<Ask>,
    pub(super) refused: mpsc::Receiver<Secret>,
    pub(super) changed: mpsc::Receiver<()>,
}

/// Runs the keeper until every handle on it is dropped; then its ports close.
pub(super) async fn run(
    mut account: Account,
    mut wire: impl Wire,
    heard: Heard,
    told: Told,
    (clock, log): (Clock, Logger),
) {
    let Heard {
        mut asks,
        mut refused,
        mut changed,
    } = heard;
    let (back, mut inbox) = mpsc::channel(INBOX);
    let mut desk = Desk {
        calls: BTreeMap::new(),
        pages: BTreeMap::new(),
        ports: BTreeMap::new(),
        next: 0,
        clock,
        log,
    };
    loop {
        let due = account.next_due().map(|at| clock.instant(at));
        // A call first: a sign-out asked as a kept sign-in comes due goes before its refresh.
        let input = tokio::select! {
            biased;
            ask = asks.recv() => {
                let Some(ask) = ask else { break };
                match desk.called(ask, &mut wire) {
                    Some(input) => input,
                    None => continue,
                }
            }
            Some(mail) = inbox.recv() => desk.mailed(mail),
            Some(token) = refused.recv() => Input::RelayRefused(token),
            Some(()) = changed.recv() => Input::Kept(wire.load().await),
            () = sleep_until(due) => Input::Due,
        };
        desk.feed(&mut account, &mut wire, &back, &told, input)
            .await;
    }
    for port in desk.ports.values() {
        port.abort();
    }
}

/// Sleeps until `due`, or for ever when nothing is due.
async fn sleep_until(due: Option<Instant>) {
    match due {
        Some(due) => tokio::time::sleep_until(due).await,
        None => std::future::pending().await,
    }
}

impl Desk {
    fn number(&mut self) -> u64 {
        self.next = self.next.wrapping_add(1);
        self.next
    }

    /// The machine's input for a call; none when it is answered here (no randomness).
    fn called(&mut self, ask: Ask, wire: &mut impl Wire) -> Option<Input> {
        let call = CallId(self.number());
        let input = match ask.call {
            AccountAsk::Status => Input::Status(call),
            AccountAsk::Begin(how) => {
                let seed = match wire.seed() {
                    Ok(seed) => seed,
                    Err(error) => {
                        let words = format!("no randomness for a sign-in: {error}");
                        drop(ask.reply.send(AccountAnswer::Failed(words)));
                        return None;
                    }
                };
                Input::Begin { call, how, seed }
            }
            AccountAsk::Cancel(attempt) => Input::Cancel { call, attempt },
            AccountAsk::SignOut => Input::SignOut(call),
            // The machines, remote access and the trust log are reached by `serve`
            // (`crate::relay`, `crate::remote`, `crate::trust`), never by the sign-in's keeper; a keeper asked is one a command
            // started alone.
            AccountAsk::Machines | AccountAsk::Trust(_) | AccountAsk::Remote(_) => {
                drop(ask.reply.send(AccountAnswer::Refused(NO_RELAY.to_owned())));
                return None;
            }
        };
        self.calls.insert(call, ask.reply);
        Some(input)
    }

    /// The machine's input for a wire task's mail.
    fn mailed(&mut self, mail: Mail) -> Input {
        match mail {
            Mail::Input(input) => input,
            Mail::Callback {
                attempt,
                params,
                page,
            } => {
                let id = PageId(self.number());
                self.pages.insert(id, page);
                Input::Callback {
                    attempt,
                    page: id,
                    params,
                }
            }
        }
    }

    /// Feeds `input`, then carries out every effect, the inputs they give back fed in turn.
    async fn feed(
        &mut self,
        account: &mut Account,
        wire: &mut impl Wire,
        back: &Back,
        told: &Told,
        input: Input,
    ) {
        let mut inputs = VecDeque::from([input]);
        let mut effects = Vec::new();
        while let Some(input) = inputs.pop_front() {
            account.on(self.clock.now(), input, &mut effects);
            for effect in effects.drain(..) {
                if let Some(input) = self.carry(wire, back, told, effect).await {
                    inputs.push_back(input);
                }
            }
        }
    }

    /// Carries out one effect; the input it gives back at once, if any.
    async fn carry(
        &mut self,
        wire: &mut impl Wire,
        back: &Back,
        told: &Told,
        effect: Effect,
    ) -> Option<Input> {
        match effect {
            Effect::Answer(call, answer) => {
                if let Some(reply) = self.calls.remove(&call) {
                    drop(reply.send(answered(answer)));
                }
            }
            Effect::Http(id, request) => wire.http(id, request, back.clone()),
            Effect::Listen(attempt) => {
                let port = wire.listen(attempt.clone(), back.clone());
                if let Some(old) = self.ports.insert(attempt, port) {
                    old.abort();
                }
            }
            Effect::Unlisten(attempt) => {
                if let Some(port) = self.ports.remove(&attempt) {
                    port.abort();
                }
            }
            Effect::Page(id, page) => {
                if let Some(reply) = self.pages.remove(&id) {
                    let _unheard = reply.send(page);
                }
            }
            Effect::Save(stored) => return Some(Input::Saved(wire.save(stored).await)),
            Effect::Changed(snapshot) => {
                self.said(&snapshot);
                told.snapshot.send_replace(*snapshot);
            }
            Effect::Relay(token) => {
                told.relay.send_replace(token);
            }
        }
        None
    }

    /// Logs where the sign-in stands now: its state, and a problem if there is one; never the
    /// account's address or a token (S7).
    fn said(&self, snapshot: &AuthSnapshot) {
        let state = serde_json::to_value(&snapshot.state).unwrap_or_default();
        let state = state.as_str().unwrap_or("unknown").to_owned();
        let level = if snapshot.problem.is_some() {
            Level::Warn
        } else {
            Level::Info
        };
        let mut line = Log::new(level, "account.changed").with("state", state);
        if let Some(problem) = &snapshot.problem {
            line = line.with("problem", problem);
        }
        self.log.write(&line);
    }
}

/// The machine's answer as the core takes it.
fn answered(answer: Answer) -> AccountAnswer {
    match answer {
        Answer::Status(snapshot) => AccountAnswer::Status(snapshot),
        Answer::Begun(begun) => AccountAnswer::Begun(Box::new(begun)),
        Answer::Cancelled => AccountAnswer::Cancelled,
        Answer::SignedOut(done) => AccountAnswer::SignedOut(done),
        Answer::Refused(Refusal::SignedIn) => AccountAnswer::SignedIn,
        Answer::Refused(Refusal::UnknownAttempt) => AccountAnswer::UnknownAttempt,
        Answer::Refused(Refusal::Failed(words)) => AccountAnswer::Failed(words),
    }
}
