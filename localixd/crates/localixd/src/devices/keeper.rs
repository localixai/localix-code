//! The shell's keeper of devices (`invite`, `devices`, `revoke`, a manager's "always"): each
//! [`Effect::Devices`](localixd_core::Effect::Devices) carried out on a task of its own, the files
//! read and written on a blocking thread (async-spawn-blocking), the answer mailed back as
//! [`Input::Devices`]. A revoke reads the grants again and mails them ([`Input::Grants`]) before
//! its answer, so the revoked device's connections close first: one that revokes itself gets no
//! answer, its connection closed before it.

use std::collections::BTreeMap;
use std::path::PathBuf;

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::frame::AskId;
use localixd_core::{DevicesAnswer, DevicesAsk, Input, Level, Log};
use tokio::sync::oneshot;
use tokio::task::JoinSet;

use super::{allow_asked, capability_name, list_devices, read_view, revoke_device, set_role};
use crate::adapters::Mailbox;
use crate::boot::BootError;
use crate::invites::{InviteAsk, InviteDesk};
use crate::log::Logger;
use crate::shell::Mail;

/// What a daemon run by `serve` keeps devices with: its folder, its environment (for `~` in
/// `access.toml`), and the desk of the invites' owner (the link's keeper), when it runs one.
#[derive(Debug, Clone)]
pub struct DevicesKeeper {
    /// The daemon's folder.
    pub home: PathBuf,
    /// The daemon's environment.
    pub env: BTreeMap<String, String>,
    /// Where invites are handed to the link's keeper; none when nothing holds invites.
    pub desk: Option<InviteDesk>,
}

/// What the adapters carry the devices calls with: the mailbox the answers go to, the log, and
/// the keeper once `serve` gives one (none, as for `acp --embedded`: the daemon keeps none).
#[derive(Debug, Clone)]
pub struct DevicesLink {
    mailbox: Mailbox,
    log: Logger,
    keeper: Option<DevicesKeeper>,
}

impl DevicesLink {
    /// No keeper yet.
    #[must_use]
    pub const fn new(mailbox: Mailbox, log: Logger) -> Self {
        Self {
            mailbox,
            log,
            keeper: None,
        }
    }

    /// Serves the devices calls with `keeper` from now on.
    pub fn serve(&mut self, keeper: DevicesKeeper) {
        self.keeper = Some(keeper);
    }

    /// Carries out one devices call on a task of `tasks`.
    pub fn call(&self, tasks: &mut JoinSet<()>, ask: AskId, call: DevicesAsk) {
        let (mailbox, keeper) = (self.mailbox.clone(), self.keeper.clone());
        tasks.spawn(keep(mailbox, keeper, self.log, ask, call));
    }
}

/// What a devices call is told when no keeper runs (`acp --embedded`).
const NO_DEVICES: &str = "this daemon keeps no devices: run localixd serve";
/// What an invite is told when nothing takes invites.
const NO_INVITES: &str = "this daemon takes no invites: run localixd serve";

/// Carries out `call` with `keeper` (none: the daemon keeps no devices) and mails the answer.
async fn keep(
    mailbox: Mailbox,
    keeper: Option<DevicesKeeper>,
    log: Logger,
    ask: AskId,
    call: DevicesAsk,
) {
    let answer = match (keeper, call) {
        (
            None,
            DevicesAsk::List
            | DevicesAsk::Revoke { .. }
            | DevicesAsk::Allow { .. }
            | DevicesAsk::Set { .. },
        ) => unavailable(NO_DEVICES),
        (None, DevicesAsk::Invite { .. }) => unavailable(NO_INVITES),
        (Some(keeper), DevicesAsk::List) => {
            let home = keeper.home;
            match tokio::task::spawn_blocking(move || list_devices(&home)).await {
                Ok(Ok(list)) => DevicesAnswer::Listed(Box::new(list)),
                Ok(Err(error)) => unavailable(&error.to_string()),
                Err(error) => unavailable(&error.to_string()),
            }
        }
        (Some(keeper), DevicesAsk::Revoke { device, .. }) => {
            revoke(&mailbox, keeper, log, device).await
        }
        (Some(keeper), DevicesAsk::Set { params, by }) => {
            let change = move |home: &std::path::Path| set_role(home, &params, &by);
            match regranted(&mailbox, keeper, log, change).await {
                Ok(()) => DevicesAnswer::Set,
                Err(answer) => answer,
            }
        }
        (Some(keeper), DevicesAsk::Allow { device, capability }) => {
            let home = keeper.home;
            let words = [capability_name(capability)];
            let done =
                tokio::task::spawn_blocking(move || allow_asked(&home, device.as_str(), &words))
                    .await;
            match done {
                Ok(Ok(())) => DevicesAnswer::Allowed,
                Ok(Err(error)) => unavailable(&error.to_string()),
                Err(error) => unavailable(&error.to_string()),
            }
        }
        (Some(keeper), DevicesAsk::Invite { invite, by }) => match keeper.desk {
            None => unavailable(NO_INVITES),
            Some(desk) => invite_on(&desk, *invite, by).await,
        },
    };
    drop(mailbox.send(Mail::Input(Input::Devices(ask, answer))).await);
}

fn unavailable(why: &str) -> DevicesAnswer {
    DevicesAnswer::Unavailable(why.to_owned())
}

/// Revokes `device`, then mails every device's grant as the files say now.
async fn revoke(
    mailbox: &Mailbox,
    keeper: DevicesKeeper,
    log: Logger,
    device: localixd_contracts::ids::DeviceId,
) -> DevicesAnswer {
    let DevicesKeeper { home, env, .. } = keeper;
    let done = tokio::task::spawn_blocking(move || revoked(&home, &env, &device)).await;
    match done {
        Ok(Ok(Ok(grants))) => {
            drop(mailbox.send(Mail::Input(Input::Grants(grants))).await);
            DevicesAnswer::Revoked
        }
        Ok(Ok(Err(error))) => {
            log.write(&Log::new(Level::Warn, "access.unreadable").with("error", error));
            DevicesAnswer::Revoked
        }
        Ok(Err(error)) => unavailable(&error.to_string()),
        Err(error) => unavailable(&error.to_string()),
    }
}

/// Makes `change` to the files, then mails every device's grant as the watch reads it before the
/// answer, so the change holds on every open connection first (B7). A refusal is the caller's.
async fn regranted(
    mailbox: &Mailbox,
    keeper: DevicesKeeper,
    log: Logger,
    change: impl FnOnce(&std::path::Path) -> Result<(), super::DevicesError> + Send + 'static,
) -> Result<(), DevicesAnswer> {
    let DevicesKeeper { home, env, .. } = keeper;
    let done = tokio::task::spawn_blocking(move || {
        change(&home)?;
        Ok::<_, super::DevicesError>(read_view(&home, &env).map(|view| view.told(true)))
    })
    .await;
    match done {
        Ok(Ok(Ok(grants))) => {
            drop(mailbox.send(Mail::Input(Input::Grants(grants))).await);
            Ok(())
        }
        Ok(Ok(Err(error))) => {
            log.write(&Log::new(Level::Warn, "access.unreadable").with("error", error));
            Ok(())
        }
        Ok(Err(super::DevicesError::Refused(why))) => Err(DevicesAnswer::Refused(why)),
        Ok(Err(error)) => Err(unavailable(&error.to_string())),
        Err(error) => Err(unavailable(&error.to_string())),
    }
}

/// Revokes `device`, then every device's grant as the watch reads it (`AccessView::told`, a
/// keeper runs under `serve`), the account's devices with the rest; a file that does not read
/// back leaves the grants to the watch.
fn revoked(
    home: &std::path::Path,
    env: &BTreeMap<String, String>,
    device: &localixd_contracts::ids::DeviceId,
) -> Result<Result<Vec<DeviceGrant>, BootError>, super::DevicesError> {
    revoke_device(home, device)?;
    Ok(read_view(home, env).map(|view| view.told(true)))
}

/// Hands an invite to the invites' owner and waits for its word.
async fn invite_on(
    desk: &InviteDesk,
    invite: localixd_contracts::ext::devices::DevicesInviteParams,
    by: localixd_contracts::ids::DeviceId,
) -> DevicesAnswer {
    let (reply, said) = oneshot::channel();
    if desk.send(InviteAsk { invite, by, reply }).await.is_err() {
        return unavailable(NO_INVITES);
    }
    match said.await {
        Ok(Ok(until)) => DevicesAnswer::Invited(until),
        Ok(Err(why)) => DevicesAnswer::Refused(why),
        Err(_gone) => unavailable(NO_INVITES),
    }
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use super::*;

    /// "a revoke mails every device's grant: the account's other devices keep theirs, and their
    /// connections stay open"
    #[test]
    fn a_revoke_keeps_the_grants_of_the_accounts_other_devices() {
        let home = tempfile::TempDir::new().unwrap();
        let mac = "4c769ca19f77fc7b0d96762d31be401f";
        let trust = home.path().join(crate::trust::TRUST_FOLDER);
        std::fs::create_dir_all(&trust).unwrap();
        let noise = super::super::base64url(&[7; 32]);
        let log = serde_json::json!({
            "account": "person-1",
            "entries": [],
            "devices": [{ "device": mac, "noise": noise, "name": "Mac" }],
        });
        std::fs::write(trust.join(crate::trust::LOG_FILE), log.to_string()).unwrap();
        let phone = super::super::add_browser(home.path(), &[9; 32], "Phone", "chat").unwrap();
        let env = BTreeMap::from([("HOME".to_owned(), "/nonexistent/person".to_owned())]);
        let grants = revoked(home.path(), &env, &phone).unwrap().unwrap();
        let devices: Vec<&str> = grants.iter().map(|grant| grant.device.as_str()).collect();
        assert!(devices.contains(&mac), "{devices:?}");
        assert!(!devices.contains(&phone.as_str()), "{devices:?}");
    }
}
