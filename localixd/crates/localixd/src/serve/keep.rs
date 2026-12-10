//! What only `serve` keeps besides the core: the daemon's keys, the person's sign-in, and while
//! the relay is on, the link and the relay's client (`docs/link.md`, "The machine's side").

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

use localixd_config::daemon::DaemonSettings;

use super::RunError;
use crate::adapters::{Adapters, Mailbox};
use crate::log::Logger;
use crate::relay::{Machines, MachinesSetup};

/// What only `serve` keeps: the daemon's two keys, made on its first start; the person's
/// sign-in (`crate::account`) with the relay's token; while the relay is on, the link, the
/// invites it answers and the relay's client (`crate::relay`); the devices' files. Each is handed
/// to the adapters; the link's handle, to stop it, and the relay's client, for the listeners.
pub(super) async fn keep(
    adapters: &mut Adapters,
    (home, env, log): (&Path, &BTreeMap<String, String>, Logger),
    mailbox: &Mailbox,
    (seed, settings): (u64, &DaemonSettings),
) -> Result<(Option<crate::link::LinkHandle>, Option<Machines>), RunError> {
    let keys = |error: crate::identity::IdentityError| RunError::Link(error.to_string());
    let identity = Arc::new(crate::identity::ensure(home).map_err(keys)?);
    let device = Arc::new(crate::identity::ensure_device(home).map_err(keys)?);
    let relay = settings.relay.relay();
    let issuer = settings.account.issuer();
    let account = crate::account::AccountKeeper::start(home, issuer, relay.as_ref(), log);
    let token = account.relay_token();
    let Some(relay) = relay else {
        adapters.serve_account(account, None);
        adapters.serve_devices(crate::devices::DevicesKeeper {
            home: home.to_path_buf(),
            env: env.clone(),
            desk: None,
        });
        return Ok((None, None));
    };
    let machines = Machines::new(
        home.to_path_buf(),
        MachinesSetup {
            relay: relay.clone(),
            token: token.clone(),
            account: account.changes(),
            identity: Arc::clone(&identity),
            device: Arc::clone(&device),
        },
        log,
    );
    adapters.serve_account(account, Some(machines.clone()));
    let setup = crate::link::RelaySetup {
        relay,
        token,
        identity,
        device,
    };
    let (link, keeper) = crate::link::serve(home, env, (log, mailbox.clone(), seed), setup)
        .await
        .map_err(RunError::Link)?;
    adapters.serve_devices(keeper);
    Ok((Some(link), Some(machines)))
}
