//! What the adapters carry the account calls with: each
//! [`Effect::Account`](localixd_core::Effect::Account) asked on a task of its own, the answer
//! mailed back as [`Input::Account`]: the sign-in's calls of the keeper, the machines' calls of
//! the relay's client (`crate::relay`); and every change of the sign-in mailed as
//! [`Input::AccountChanged`], the first at once; the trust log's calls, of its keeper
//! (`crate::trust`). With no keeper (`acp --embedded`, which keeps no sign-in) every call says so;
//! with the relay off, every machines and trust call says that.

use localixd_contracts::frame::AskId;
use localixd_core::{AccountAnswer, AccountAsk, Input};
use tokio::task::JoinSet;

use super::AccountKeeper;
use crate::adapters::Mailbox;
use crate::relay::Machines;
use crate::shell::Mail;
use crate::trust::TrustHandle;

/// What a call is told when the daemon keeps no sign-in.
const NO_ACCOUNT: &str = "this daemon keeps no sign-in: run localixd serve";
/// What a machines call is told while the relay is off.
const RELAY_OFF: &str = "the relay is off ([relay] enabled = false in daemon.toml)";

/// The adapters' way to the keeper, once `serve` gives one.
#[derive(Debug, Clone)]
pub struct AccountLink {
    mailbox: Mailbox,
    keeper: Option<AccountKeeper>,
    machines: Option<(Machines, TrustHandle)>,
}

impl AccountLink {
    /// No keeper yet.
    #[must_use]
    pub const fn new(mailbox: Mailbox) -> Self {
        Self {
            mailbox,
            keeper: None,
            machines: None,
        }
    }

    /// Serves the account calls with `keeper`, and the machines' and the trust log's with
    /// `machines` while the relay is on, from now on; tells the core where the sign-in stands now
    /// and at every change, on a task of `tasks`.
    pub fn serve(
        &mut self,
        keeper: AccountKeeper,
        machines: Option<(Machines, TrustHandle)>,
        tasks: &mut JoinSet<()>,
    ) {
        let mut changes = keeper.changes();
        let mailbox = self.mailbox.clone();
        tasks.spawn(async move {
            loop {
                let snapshot = changes.borrow_and_update().clone();
                let input = Input::AccountChanged(Box::new(snapshot));
                if mailbox.send(Mail::Input(input)).await.is_err() {
                    return;
                }
                if changes.changed().await.is_err() {
                    return;
                }
            }
        });
        self.keeper = Some(keeper);
        self.machines = machines;
    }

    /// Carries out one account call on a task of `tasks`.
    pub fn call(&self, tasks: &mut JoinSet<()>, ask: AskId, call: AccountAsk) {
        let (mailbox, keeper) = (self.mailbox.clone(), self.keeper.clone());
        let machines = self.machines.clone();
        tasks.spawn(async move {
            let answer = match (keeper, machines, call) {
                (None, _, _) => AccountAnswer::Failed(NO_ACCOUNT.to_owned()),
                (Some(_), None, AccountAsk::Machines | AccountAsk::Trust(_)) => {
                    AccountAnswer::Refused(RELAY_OFF.to_owned())
                }
                (Some(_), Some((machines, _)), AccountAsk::Machines) => machines.list().await,
                (Some(_), Some((_, trust)), AccountAsk::Trust(ask)) => trust.ask(ask).await,
                (Some(keeper), _, call) => keeper.ask(call).await,
            };
            drop(mailbox.send(Mail::Input(Input::Account(ask, answer))).await);
        });
    }
}
