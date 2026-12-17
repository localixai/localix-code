//! The trust keeper: the one task that owns this machine's copy of the account's log and the
//! enrolments in flight (P2). It follows the sign-in: signed in to an account, the log kept for
//! another is dropped and the relay's read; signed out, the enrolments end. Each change of the
//! log is written to `trust/log.json`, published to the handshakes ([`super::TrustHandle`]), told
//! to the core, and read again as access, so a device the log removed loses its connections at
//! once. One timer, for the enrolments' next due moment (E5).

use std::collections::{BTreeMap, VecDeque};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use localixd_account::secrets::Secret;
use localixd_contracts::ext::account::{AuthSnapshot, AuthState};
use localixd_contracts::ext::machines::MachineId;
use localixd_contracts::relay::RelayUrl;
use localixd_contracts::time::{Now, Timestamp};
use localixd_contracts::wire::Open;
use localixd_core::{Input, Level, Log as Said};
use localixd_e2e::KeyPair;
use localixd_e2e::device::DeviceKey;
use localixd_trust::KeyId;
use localixd_trust::enroll::{Approver, Newcomer};
use localixd_trust::sas::{Code, Rid};
use tokio::sync::{mpsc, watch};
use tokio::task::JoinHandle;
use tokio::time::Instant;

use super::store::{self, Kept, Problem, ProblemKind};
use super::{TrustInbox, TrustMail, TrustNow};
use crate::adapters::Mailbox;
use crate::link::LinkHandle;
use crate::log::Logger;
use crate::shell::Mail;
use crate::watch::AccessFollow;

/// How long one call of the relay's log may take.
const RELAY_WITHIN: Duration = Duration::from_secs(15);

/// What the keeper runs on, as `serve` made it.
pub struct TrustSetup {
    /// The handle's other side ([`super::handle`]).
    pub inbox: TrustInbox,
    /// The daemon's folder.
    pub home: PathBuf,
    /// The log.
    pub log: Logger,
    /// The shell's mailbox: what the core is told.
    pub mailbox: Mailbox,
    /// The relay.
    pub relay: RelayUrl,
    /// The account's token for it, as it changes.
    pub token: watch::Receiver<Option<Secret>>,
    /// Where the sign-in stands, as it changes.
    pub account: watch::Receiver<AuthSnapshot>,
    /// The daemon's device key: it signs this machine's entries.
    pub device: Arc<DeviceKey>,
    /// The daemon's Noise key, recorded in the log.
    pub identity: Arc<KeyPair>,
    /// The link: enrolment frames are said on it.
    pub link: LinkHandle,
    /// Access, read again after the log changed.
    pub follow: AccessFollow,
    /// How the machine admits: by account it neither writes the log's first entry nor asks to
    /// join, and a log the account has from before is left alone.
    pub admission: localixd_contracts::relay::Admission,
    /// Where a token the relay refused is said, so the account renews it.
    pub renew: crate::account::Renewer,
}

/// This machine asking to join, with what it shows.
pub(super) struct Joining {
    pub(super) machine: Newcomer,
    pub(super) name: String,
    pub(super) platform: String,
    pub(super) code: Option<Code>,
}

pub(super) struct Keeper {
    pub(super) home: PathBuf,
    pub(super) log: Logger,
    pub(super) mailbox: Mailbox,
    pub(super) relay: RelayUrl,
    pub(super) http: localixd_http::Client,
    pub(super) token: watch::Receiver<Option<Secret>>,
    pub(super) device: Arc<DeviceKey>,
    pub(super) noise: [u8; 32],
    pub(super) own: KeyId,
    /// This machine's device id, as the contract carries it.
    pub(super) machine: MachineId,
    pub(super) link: LinkHandle,
    pub(super) follow: AccessFollow,
    pub(super) now: watch::Sender<TrustNow>,
    pub(super) started: Instant,
    pub(super) kept: Kept,
    /// The account signed in to, while a token for the relay is held.
    pub(super) subject: Option<String>,
    /// Whether the relay said where the log stands on the link since it opened: enrolment
    /// frames are said only then.
    pub(super) linked: bool,
    /// Whether this sign-in already asked to join on its own.
    pub(super) asked_join: bool,
    /// Why the relay's log was not read at the last try, while it is not: said beside a log
    /// not known, so that a person waiting on it is told rather than left to wait.
    pub(super) unread: Option<String>,
    pub(super) joining: Option<Joining>,
    pub(super) approvers: BTreeMap<Rid, Approver>,
    /// The requests of other devices answered here lately (`kept.rs`).
    pub(super) answered: VecDeque<Rid>,
    /// When the relay takes this machine's request again, after one ended `limited`.
    pub(super) join_retry_at: Option<Timestamp>,
    /// Whether the machine admits by the log: only then is the relay's log read and joined.
    pub(super) by_log: bool,
    pub(super) renew: crate::account::Renewer,
}

/// Starts the keeper on a task of its own.
#[must_use]
pub fn start(setup: TrustSetup) -> JoinHandle<()> {
    tokio::spawn(async move {
        let home = setup.home.clone();
        let read = tokio::task::spawn_blocking(move || store::read(&home)).await;
        let kept = match read {
            Ok(Ok(kept)) => kept.unwrap_or_default(),
            Ok(Err(why)) => {
                let said = Said::new(Level::Warn, "trust.unreadable").with("error", why);
                setup.log.write(&said);
                Kept::default()
            }
            Err(error) => {
                let said =
                    Said::new(Level::Warn, "trust.unreadable").with("error", error.to_string());
                setup.log.write(&said);
                Kept::default()
            }
        };
        let TrustInbox { mail, now } = setup.inbox;
        let own = KeyId::of(&setup.device.public());
        let Some(machine) = super::api::machine_id(&own) else {
            return;
        };
        let keeper = Keeper {
            own,
            machine,
            noise: *setup.identity.public().as_bytes(),
            home: setup.home,
            log: setup.log,
            mailbox: setup.mailbox,
            relay: setup.relay,
            http: localixd_http::Client::new(RELAY_WITHIN),
            token: setup.token,
            device: setup.device,
            link: setup.link,
            follow: setup.follow,
            now,
            started: Instant::now(),
            kept,
            subject: None,
            linked: false,
            asked_join: false,
            unread: None,
            joining: None,
            approvers: BTreeMap::new(),
            answered: VecDeque::new(),
            join_retry_at: None,
            by_log: setup.admission == localixd_contracts::relay::Admission::Log,
            renew: setup.renew,
        };
        keeper.run(mail, setup.account).await;
    })
}

impl Keeper {
    async fn run(
        mut self,
        mut mail: mpsc::Receiver<TrustMail>,
        mut account: watch::Receiver<AuthSnapshot>,
    ) {
        let mut token = self.token.clone();
        self.publish().await;
        loop {
            let signed = account.borrow_and_update().clone();
            let holds = token.borrow_and_update().is_some();
            self.signed(&signed, holds).await;
            let due = self.next_due();
            tokio::select! {
                got = mail.recv() => match got {
                    Some(got) => self.mail(got).await,
                    None => return,
                },
                changed = account.changed() => if changed.is_err() { return },
                changed = token.changed() => if changed.is_err() { return },
                () = sleep_until(self.started, due) => self.due().await,
            }
        }
    }

    /// The enrolments' clock: milliseconds since the keeper started.
    pub(super) fn clock(&self) -> Now {
        Now::from_millis(u64::try_from(self.started.elapsed().as_millis()).unwrap_or(u64::MAX))
    }

    /// The relay's token now.
    pub(super) fn token_now(&self) -> Option<Secret> {
        self.token.borrow().clone()
    }

    async fn mail(&mut self, mail: TrustMail) {
        match mail {
            TrustMail::Ask { call, reply } => {
                let answer = self.ask(call).await;
                drop(reply.send(answer));
            }
            TrustMail::Relay(text) => self.relay_frame(&text).await,
            TrustMail::Closed(_code) => {
                // Removed, or not let in: the log says why, and whether a later sign-in may ask
                // to join again.
                self.linked = false;
                drop(self.sync().await);
            }
            TrustMail::Peer { head, reply } => {
                let standing = self.peer(head).await;
                let _answered = reply.send(standing);
            }
        }
    }

    /// A frame of the relay about the log: it grew (read it), an enrolment's step, a renewed
    /// token taken.
    async fn relay_frame(&mut self, text: &str) {
        if let Some((seq, head)) = localixd_trust::relay::read_log_frame(text) {
            let relinked = !std::mem::replace(&mut self.linked, true);
            let ours = self.kept.log.head();
            if ours.seq != seq || ours.head != head {
                drop(self.sync().await);
            }
            if relinked {
                self.resume().await;
            }
            self.join_on_its_own().await;
        } else if text.starts_with("{\"enroll\"") {
            self.enroll_frame(text).await;
        }
    }

    /// Follows the sign-in: a new account's log is read, an old one's dropped.
    async fn signed(&mut self, snapshot: &AuthSnapshot, holds_token: bool) {
        let signed_in = snapshot.state == Open::Known(AuthState::SignedIn) && holds_token;
        let subject = (snapshot.account.as_ref())
            .filter(|_| signed_in)
            .map(|account| account.subject.clone());
        if subject == self.subject {
            return;
        }
        self.subject.clone_from(&subject);
        self.asked_join = false;
        self.unread = None;
        self.forsake().await;
        self.linked = false;
        let Some(subject) = subject else {
            self.publish().await;
            return;
        };
        // By account the log is nobody's business here: nothing kept, nothing read.
        if !self.by_log {
            self.publish().await;
            return;
        }
        if self.kept.account != subject {
            self.kept = Kept {
                account: subject,
                ..Kept::default()
            };
            self.changed().await;
        }
        drop(self.sync().await);
    }

    /// Stops the log until the person starts it over, and says so.
    pub(super) async fn problem(&mut self, kind: ProblemKind, words: String) {
        if self.kept.problem.is_some() {
            return;
        }
        let said = Said::new(Level::Warn, "trust.problem").with("problem", words.clone());
        self.log.write(&said);
        self.kept.problem = Some(Problem { kind, words });
        self.changed().await;
    }

    /// The log changed: written, published, told to the core, access read again, and the
    /// enrolment of this machine told.
    pub(super) async fn changed(&mut self) {
        let (home, kept, own) = (self.home.clone(), self.kept.clone(), self.own);
        let written = tokio::task::spawn_blocking(move || store::write(&home, &kept, &own)).await;
        let unwritten = match written {
            Ok(Ok(())) => None,
            Ok(Err(why)) => Some(why),
            Err(error) => Some(error.to_string()),
        };
        if let Some(why) = unwritten {
            self.log
                .write(&Said::new(Level::Warn, "trust.unwritten").with("error", why));
        }
        self.publish().await;
        self.follow.regrant(&self.mailbox).await;
        if let (Some(joining), Some(state)) = (self.joining.as_mut(), self.kept.log.state()) {
            let out = joining.machine.log_grew(state);
            self.carry_newcomer(out).await;
        }
    }

    /// The log as it is now, to the handshakes and the core.
    pub(super) async fn publish(&mut self) {
        self.now.send_replace(TrustNow {
            log: Arc::new(self.kept.log.clone()),
        });
        let state = self.state();
        let told = Mail::Input(Input::TrustChanged(Box::new(state)));
        drop(self.mailbox.send(told).await);
    }

    /// Whether this machine is a device of the log.
    pub(super) fn member(&self) -> bool {
        (self.kept.log.state()).is_some_and(|state| state.devices().contains_key(&self.own))
    }

    fn next_due(&self) -> Option<Now> {
        let joining = self
            .joining
            .as_ref()
            .and_then(|joining| joining.machine.next_due());
        (self.approvers.values())
            .filter_map(Approver::next_due)
            .chain(joining)
            .min()
    }

    async fn due(&mut self) {
        let now = self.clock();
        if let Some(joining) = self.joining.as_mut() {
            let out = joining.machine.due(now);
            self.carry_newcomer(out).await;
        }
        let rids: Vec<Rid> = self.approvers.keys().copied().collect();
        for rid in rids {
            if let Some(approver) = self.approvers.get_mut(&rid) {
                let out = approver.due(now);
                self.carry_approver(rid, out).await;
            }
        }
    }
}

/// Waits for the due moment, or forever when nothing is due: no timer is armed then.
async fn sleep_until(started: Instant, due: Option<Now>) {
    match due {
        Some(due) => {
            let at = started + Duration::from_millis(due.as_millis());
            tokio::time::sleep_until(at).await;
        }
        None => std::future::pending().await,
    }
}
