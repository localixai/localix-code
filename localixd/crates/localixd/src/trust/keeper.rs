//! The trust keeper: the one task that owns this machine's copy of the account's log and the
//! enrolments in flight (P2). It follows the sign-in: signed in to an account, the log kept for
//! another is dropped and the relay's read; signed out, the enrolments end. What follows each
//! change of the log is `grown.rs`. One timer, for the enrolments' next due moment (E5).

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
use localixd_core::{Level, Log as Said};
use localixd_e2e::KeyPair;
use localixd_e2e::device::DeviceKey;
use localixd_trust::enroll::{Approver, Newcomer};
use localixd_trust::sas::{Code, Rid};
use localixd_trust::{KeyId, State};
use tokio::sync::{mpsc, watch};
use tokio::task::JoinHandle;

use super::store::{self, Kept};
use super::{TrustInbox, TrustMail, TrustNow};
use crate::adapters::Mailbox;
use crate::clock::Started;
use crate::link::LinkHandle;
use crate::log::Logger;
use crate::shell::blocking;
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
    /// join, and a log the same account has from before is left alone.
    pub admission: localixd_contracts::relay::Admission,
    /// Where a token the relay refused is said, so the account renews it.
    pub renew: crate::account::Renewer,
}

/// This machine asking to join, with what it shows.
pub(super) struct Joining {
    pub(super) machine: Newcomer,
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
    /// The enrolments' clock.
    pub(super) started: Started,
    pub(super) kept: Kept,
    /// The log's state at its last change here, by which a device removed since is known
    /// (`grown.rs`); none while no log is held.
    pub(super) last: Option<State>,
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
    /// When this machine answered requests with its key, lately (`kept.rs`).
    pub(super) answers: VecDeque<Now>,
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
        let read = blocking(move || store::read(&home)).await;
        let kept = read.unwrap_or_else(|why| {
            let said = Said::new(Level::Warn, "trust.unreadable").with("error", why);
            setup.log.write(&said);
            None
        });
        let kept = kept.unwrap_or_default();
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
            started: Started::begin(),
            last: kept.log.state().cloned(),
            kept,
            subject: None,
            linked: false,
            asked_join: false,
            unread: None,
            joining: None,
            approvers: BTreeMap::new(),
            answered: VecDeque::new(),
            answers: VecDeque::new(),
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
                () = self.started.sleep_until(due) => self.due().await,
            }
        }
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
            TrustMail::Opened => self.linked = false,
            TrustMail::Closed => {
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

    /// A frame of the relay about the log: it grew (read it), or an enrolment's step.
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
        // A log kept for another account names devices this one never let in: dropped however the
        // machine admits. By account, a machine that keeps none writes none.
        let kept_any = self.by_log || !self.kept.account.is_empty();
        if self.kept.account != subject && kept_any {
            self.kept = Kept {
                account: subject,
                // A key is given before the sign-in it is for, so the mark holds over it.
                by_key: self.kept.by_key,
                ..Kept::default()
            };
            self.changed().await;
        }
        if self.member() {
            self.keyed(false).await;
        }
        // By account the log is nobody's business here: nothing read, nothing written.
        if !self.by_log {
            self.publish().await;
            return;
        }
        drop(self.sync().await);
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
        let now = self.started.now();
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
