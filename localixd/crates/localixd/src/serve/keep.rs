//! What only `serve` keeps besides the core: the daemon's keys, the person's sign-in, and while
//! the relay is on, the remote access switch, the link, the account's trust log and the relay's
//! client (`docs/link.md`, "The machine's side").

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

use localixd_config::daemon::DaemonSettings;
use localixd_contracts::relay::{Admission, RelayUrl};

use super::RunError;
use crate::account::{AccountKeeper, RelayParts};
use crate::adapters::{Adapters, Mailbox};
use crate::log::Logger;
use crate::relay::{Machines, MachinesSetup};
use crate::watch::{AccessFollow, KeptFiles};

/// What [`keep`] hands back: the link's handle, to stop it; the relay's client, for the
/// listeners; the keepers of the daemon's own files, for the folder's watch.
pub(super) struct Kept {
    pub(super) link: Option<crate::link::LinkHandle>,
    pub(super) machines: Option<Machines>,
    pub(super) files: KeptFiles,
}

/// What only `serve` keeps: the daemon's two keys, made on its first start; the person's
/// sign-in (`crate::account`) with the relay's token; while the relay is on, the remote access
/// switch (`crate::remote`), which gives the link the token only while it is on, the link, the
/// invites it answers, the account's trust log (`crate::trust`) and the relay's client
/// (`crate::relay`); the devices' files. Each is handed to the adapters.
pub(super) async fn keep(
    adapters: &mut Adapters,
    (home, env, log): (&Path, &BTreeMap<String, String>, Logger),
    mailbox: &Mailbox,
    (seed, settings): (u64, &DaemonSettings),
) -> Result<Kept, RunError> {
    adapters.serve_screens(crate::twin::Twin::new(env.clone(), home.to_path_buf()));
    let keys = |error: crate::identity::IdentityError| RunError::Link(error.to_string());
    let identity = Arc::new(crate::identity::ensure(home).map_err(keys)?);
    let device = Arc::new(crate::identity::ensure_device(home).map_err(keys)?);
    let relay = settings.relay.relay();
    let admission = settings.relay.admission();
    let issuer = settings.account.issuer();
    let account = AccountKeeper::start(home, issuer, relay.as_ref(), log);
    let Some(relay) = relay else {
        adapters.serve_account(account.clone(), None);
        adapters.serve_devices(crate::devices::DevicesKeeper {
            home: home.to_path_buf(),
            env: env.clone(),
            desk: None,
        });
        let files = KeptFiles {
            account,
            remote: None,
        };
        return Ok(Kept {
            link: None,
            machines: None,
            files,
        });
    };
    let keys = (identity, device);
    linked(
        adapters,
        (home, env, log),
        mailbox,
        (seed, admission),
        (account, relay, keys),
    )
    .await
}

/// The folder's watch, with the keepers of the daemon's own files when `serve` holds them; the
/// link's handle and the relay's client, for the listeners and the daemon's end.
pub(super) async fn follow(
    adapters: &mut Adapters,
    (home, env, log): (&Path, &BTreeMap<String, String>, Logger),
    held: Option<Kept>,
) -> (Option<crate::link::LinkHandle>, Option<Machines>) {
    let serve = held.is_some();
    let (link, machines, kept) = match held {
        Some(held) => (held.link, held.machines, Some(held.files)),
        None => (None, None, None),
    };
    let follow = AccessFollow {
        home: home.to_path_buf(),
        env: env.clone(),
        log,
        serve,
        kept,
        wall: crate::clock::unix_millis,
    };
    adapters.follow_access(follow).await;
    (link, machines)
}

/// The daemon's two keys.
type Keys = (
    Arc<localixd_e2e::KeyPair>,
    Arc<localixd_e2e::device::DeviceKey>,
);

/// What `serve` keeps while the relay is on: the switch, the relay's client, the link and the
/// trust log, each on the account's token.
async fn linked(
    adapters: &mut Adapters,
    (home, env, log): (&Path, &BTreeMap<String, String>, Logger),
    mailbox: &Mailbox,
    (seed, admission): (u64, Admission),
    (account, relay, (identity, device)): (AccountKeeper, RelayUrl, Keys),
) -> Result<Kept, RunError> {
    let token = account.relay_token();
    let remote = crate::remote::start(crate::remote::RemoteSetup {
        home: home.to_path_buf(),
        log,
        relay: relay.clone(),
        token: token.clone(),
        renew: account.renewer(),
    })
    .await;
    let (trust, inbox) = crate::trust::handle();
    let machines = Machines::new(MachinesSetup {
        relay: relay.clone(),
        token: token.clone(),
        account: account.changes(),
        identity: Arc::clone(&identity),
        device: Arc::clone(&device),
        trust: trust.clone(),
        admission,
        renew: account.renewer(),
    });
    let changes = account.changes();
    let parts = RelayParts {
        machines: machines.clone(),
        trust: trust.clone(),
        remote: remote.handle.clone(),
        admission,
    };
    adapters.serve_account(account.clone(), Some(parts));
    let setup = crate::link::RelaySetup {
        relay: relay.clone(),
        token: remote.gated,
        identity: Arc::clone(&identity),
        device: Arc::clone(&device),
        trust: (admission == Admission::Log).then_some(trust),
        admits: admission,
        renew: account.renewer(),
        state: remote.link,
        find: Adapters::finder(home),
        twin: crate::twin::Twin::new(env.clone(), home.to_path_buf()),
    };
    let (link, keeper) = crate::link::serve(home, env, (log, mailbox.clone(), seed), setup)
        .await
        .map_err(RunError::Link)?;
    adapters.serve_devices(keeper);
    let follow = AccessFollow {
        home: home.to_path_buf(),
        env: env.clone(),
        log,
        serve: true,
        kept: None,
        wall: crate::clock::unix_millis,
    };
    // The keeper runs as long as the daemon: its handle's senders end it.
    drop(crate::trust::start(crate::trust::TrustSetup {
        inbox,
        home: home.to_path_buf(),
        log,
        mailbox: mailbox.clone(),
        relay,
        token,
        account: changes,
        device,
        identity,
        link: link.clone(),
        follow,
        admission,
        renew: account.renewer(),
    }));
    let files = KeptFiles {
        account,
        remote: Some(remote.handle),
    };
    Ok(Kept {
        link: Some(link),
        machines: Some(machines),
        files,
    })
}
