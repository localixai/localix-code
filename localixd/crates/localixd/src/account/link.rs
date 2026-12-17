//! What the adapters carry the account calls with: each
//! [`Effect::Account`](localixd_core::Effect::Account) asked on a task of its own, the answer
//! mailed back as [`Input::Account`]: the sign-in's calls of the keeper, the machines' calls of
//! the relay's client (`crate::relay`), remote access of its switch (`crate::remote`); and every
//! change of the sign-in or of remote access mailed as [`Input::AccountChanged`], the first at
//! once, the switch and the link said on the snapshot; the trust log's calls, of its keeper
//! (`crate::trust`), which a machine that admits by account has nothing to do with. With no
//! keeper (`acp --embedded`, which keeps no sign-in) every call says so; with the relay off,
//! every machines, remote and trust call says that.

use localixd_contracts::ext::account::AuthSnapshot;
use localixd_contracts::ext::remote::RemoteState;
use localixd_contracts::frame::AskId;
use localixd_contracts::relay::Admission;
use localixd_contracts::wire::Open;
use localixd_core::{AccountAnswer, AccountAsk, Input, TrustAsk};
use tokio::task::JoinSet;

use super::AccountKeeper;
use crate::adapters::Mailbox;
use crate::relay::Machines;
use crate::remote::{RemoteHandle, RemoteNow};
use crate::shell::Mail;
use crate::trust::TrustHandle;

/// What a call is told when the daemon keeps no sign-in.
const NO_ACCOUNT: &str = "this daemon keeps no sign-in: run localixd serve";
/// What a machines call is told while the relay is off.
const RELAY_OFF: &str = "the relay is off ([relay] enabled = false in daemon.toml)";
/// What a call of the device log is told by a machine that admits by account.
pub(crate) const BY_ACCOUNT: &str = "this machine lets in every device signed in to its \
     account, so there is no device to approve or join here ([relay] admission = \"account\" in \
     daemon.toml; \"log\" asks for approvals)";

/// What `serve` keeps beside the sign-in while the relay is on.
#[derive(Debug, Clone)]
pub struct RelayParts {
    /// The relay's client.
    pub machines: Machines,
    /// The account's trust log.
    pub trust: TrustHandle,
    /// The remote access switch.
    pub remote: RemoteHandle,
    /// How the machine admits the account's devices.
    pub admission: Admission,
}

/// The adapters' way to the keeper, once `serve` gives one.
#[derive(Debug, Clone)]
pub struct AccountLink {
    mailbox: Mailbox,
    keeper: Option<AccountKeeper>,
    relay: Option<RelayParts>,
}

impl AccountLink {
    /// No keeper yet.
    #[must_use]
    pub const fn new(mailbox: Mailbox) -> Self {
        Self {
            mailbox,
            keeper: None,
            relay: None,
        }
    }

    /// Serves the account calls with `keeper`, and the machines', remote access's and the trust
    /// log's with `relay` while the relay is on, from now on; tells the core where the sign-in
    /// and remote access stand now and at every change, on a task of `tasks`.
    pub fn serve(
        &mut self,
        keeper: AccountKeeper,
        relay: Option<RelayParts>,
        tasks: &mut JoinSet<()>,
    ) {
        let mut changes = keeper.changes();
        let mut remote = relay.as_ref().map(|parts| parts.remote.now());
        let mailbox = self.mailbox.clone();
        tasks.spawn(async move {
            loop {
                let snapshot = changes.borrow_and_update().clone();
                let now = remote.as_mut().map(|now| *now.borrow_and_update());
                let input = Input::AccountChanged(Box::new(with_remote(snapshot, now)));
                if mailbox.send(Mail::Input(input)).await.is_err() {
                    return;
                }
                let remote_changed = async {
                    match remote.as_mut() {
                        Some(now) => now.changed().await,
                        None => std::future::pending().await,
                    }
                };
                tokio::select! {
                    told = changes.changed() => if told.is_err() { return },
                    told = remote_changed => if told.is_err() { return },
                }
            }
        });
        self.keeper = Some(keeper);
        self.relay = relay;
    }

    /// Carries out one account call on a task of `tasks`.
    pub fn call(&self, tasks: &mut JoinSet<()>, ask: AskId, call: AccountAsk) {
        let (mailbox, keeper) = (self.mailbox.clone(), self.keeper.clone());
        let relay = self.relay.clone();
        tasks.spawn(async move {
            let answer = match (keeper, relay) {
                (None, _) => AccountAnswer::Failed(NO_ACCOUNT.to_owned()),
                (Some(keeper), relay) => answer(&keeper, relay.as_ref(), call).await,
            };
            drop(mailbox.send(Mail::Input(Input::Account(ask, answer))).await);
        });
    }
}

/// One call's answer, with the keeper and what the relay's parts are.
async fn answer(
    keeper: &AccountKeeper,
    relay: Option<&RelayParts>,
    call: AccountAsk,
) -> AccountAnswer {
    match (relay, call) {
        (None, AccountAsk::Machines | AccountAsk::Trust(_) | AccountAsk::Remote(_)) => {
            AccountAnswer::Refused(RELAY_OFF.to_owned())
        }
        (Some(parts), AccountAsk::Machines) => parts.machines.list().await,
        (Some(parts), AccountAsk::Remote(on)) => parts.remote.set(on).await,
        // By account, the log's state may still be read (an older page asks it); nothing else.
        (Some(parts), AccountAsk::Trust(ask))
            if parts.admission == Admission::Account && !matches!(ask, TrustAsk::State) =>
        {
            AccountAnswer::Refused(BY_ACCOUNT.to_owned())
        }
        (Some(parts), AccountAsk::Trust(ask)) => parts.trust.ask(ask).await,
        (parts, AccountAsk::Status) => {
            let answer = keeper.ask(AccountAsk::Status).await;
            if let AccountAnswer::Status(snapshot) = answer {
                let now = parts.map(|parts| *parts.remote.now().borrow());
                return AccountAnswer::Status(Box::new(with_remote(*snapshot, now)));
            }
            answer
        }
        (parts, AccountAsk::SignOut) => {
            // The relay's row of this machine goes while the token still holds.
            if let Some(parts) = parts {
                parts.remote.forget().await;
            }
            keeper.ask(AccountAsk::SignOut).await
        }
        (_, call) => keeper.ask(call).await,
    }
}

/// `snapshot` with what the remote access switch and the link stand at, when the relay is on.
fn with_remote(snapshot: AuthSnapshot, now: Option<RemoteNow>) -> AuthSnapshot {
    let Some(now) = now else { return snapshot };
    let remote = if now.on {
        RemoteState::On
    } else {
        RemoteState::Off
    };
    AuthSnapshot {
        remote: Some(Open::Known(remote)),
        link: Some(Open::Known(now.link)),
        ..snapshot
    }
}
