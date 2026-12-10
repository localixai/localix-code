//! The link out to the relay, as `serve` keeps it while the person is signed in: one task, the
//! keeper ([`keeper`]), owns the pure link machine (`localixd-link`), the invites a browser pairs
//! under (`crate::invites`), and what access says of every browser key
//! (`crate::devices::AccessView`); another machine of the account is let in by the account's trust
//! log (`crate::trust`). It arms one timer, for the
//! moment the machine names (E5, P2), and carries out the machine's effects with the WSS transport
//! (`localixd-transport`): the link's own socket ([`control`]) and each stream's ([`stream`]),
//! where the browser's handshake is answered (`localixd_e2e::respond`) and the sealed ACP becomes a
//! client connection of the device the browser's key is ([`sealed`]), with that device's grant: the
//! core's access decides every call of it as of any other connection.
//!
//! The relay is `daemon.toml`'s, read when `serve` starts; the token is the account's, followed as
//! it changes (`crate::account`), so a sign-in, a refresh and a sign-out reach the link with no
//! restart. How the link fares is written to `link.status.json` (never the token), only from what
//! happened to the link.

mod asks;
mod control;
mod effects;
pub(crate) mod files;
mod keeper;
mod sealed;
#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::wildcard_enum_match_arm,
    reason = "test code: a broken run is the test's failure"
)]
mod sim;
mod stream;
mod wire;

use localixd_contracts::access::DeviceGrant;
use localixd_link::{Control, DialId, StreamEvent, StreamKey};
use tokio::sync::{mpsc, oneshot};

use crate::devices::{AccessView, KeyRefusal};
use crate::invites::HeldInvite;

pub use keeper::{Setup, start};

/// What the link runs on besides the daemon's folder: the relay, the account's token for it as it
/// changes, and the daemon's two keys.
pub struct RelaySetup {
    /// The relay `daemon.toml` names.
    pub relay: localixd_contracts::relay::RelayUrl,
    /// The account's token for it; `None` while signed out.
    pub token: tokio::sync::watch::Receiver<Option<localixd_account::secrets::Secret>>,
    /// The daemon's Noise key.
    pub identity: std::sync::Arc<localixd_e2e::KeyPair>,
    /// The daemon's device key.
    pub device: std::sync::Arc<localixd_e2e::device::DeviceKey>,
    /// The account's trust log: the link's frames about it go there, and a machine of the
    /// account opening a stream is checked against it.
    pub trust: crate::trust::TrustHandle,
}

/// The link as `serve` keeps it: access read as it is now, the keeper started on it, and the
/// devices' keeper the core's `_ai.localix/devices/*` reach, holding invites through the
/// keeper's desk.
///
/// # Errors
/// What is wrong with `access.toml` or `devices.json`, said whole.
pub async fn serve(
    home: &std::path::Path,
    env: &std::collections::BTreeMap<String, String>,
    (log, mailbox, seed): (crate::log::Logger, crate::adapters::Mailbox, u64),
    relay: RelaySetup,
) -> Result<(LinkHandle, crate::devices::DevicesKeeper), String> {
    let (folder, environment) = (home.to_path_buf(), env.clone());
    let view = keeper::blocking(move || {
        crate::devices::read_view(&folder, &environment).map_err(|error| error.to_string())
    })
    .await?;
    let setup = Setup {
        home: home.to_path_buf(),
        env: env.clone(),
        log,
        mailbox,
        view,
        seed,
        relay: relay.relay,
        token: relay.token,
        identity: relay.identity,
        device: relay.device,
        trust: Some(relay.trust),
    };
    // The keeper runs until it is told to stop; nothing waits for its task.
    let (link, desk, _running) = start(setup).await?;
    let keeper = crate::devices::DevicesKeeper {
        home: home.to_path_buf(),
        env: env.clone(),
        desk: Some(desk),
    };
    Ok((link, keeper))
}

/// How many messages wait for the keeper before their sender waits (S6).
const QUEUE: usize = 256;

/// What the keeper is told.
#[derive(Debug)]
pub(crate) enum KeeperMail {
    /// What access says now (`access.toml`, `devices.json` read again).
    View(Box<AccessView>),
    /// Something on one dial of the link's own socket.
    Control {
        /// The link it belongs to (a link stopped and begun again is a new generation).
        generation: u64,
        /// The dial.
        dial: DialId,
        /// What happened.
        event: Control,
    },
    /// Something on one stream socket.
    Stream {
        /// The link it belongs to.
        generation: u64,
        /// The stream.
        key: StreamKey,
        /// What happened.
        event: StreamEvent,
    },
    /// A stream's handshake asks what only the keeper knows.
    Ask(Ask),
    /// A paired browser's files are written (or could not be): its grant is read back.
    Enrolled {
        /// What access says now and the device, or why the files could not be written.
        result: Result<(Box<AccessView>, localixd_contracts::ids::DeviceId), String>,
        /// Where the stream waits for its grant.
        reply: oneshot::Sender<Result<DeviceGrant, String>>,
    },
    /// A text frame to say to the relay on the link, if it is up (an enrolment's step).
    Say(String),
    /// The daemon is ending.
    Stop,
}

/// What a stream's handshake asks the keeper.
#[derive(Debug)]
pub(crate) enum Ask {
    /// Which device a browser's key is, and whether it may connect now.
    Identify {
        /// The browser's static public key.
        key: [u8; 32],
        /// The device's grant, or why it is refused.
        reply: oneshot::Sender<Result<DeviceGrant, KeyRefusal>>,
    },
    /// The invite of a nameplate, taken once.
    Invite {
        /// The nameplate, 32 lower-case hex characters.
        nameplate: String,
        /// The invite, if one is held and has not run out.
        reply: oneshot::Sender<Option<HeldInvite>>,
    },
    /// Make a paired browser a device of its invite's profile.
    Enrol {
        /// The browser's static public key.
        key: [u8; 32],
        /// The name it gave itself.
        name: String,
        /// The invite it paired under.
        invite: HeldInvite,
        /// The new device's grant, or why it could not be made.
        reply: oneshot::Sender<Result<DeviceGrant, String>>,
    },
}

/// The keeper's address, for the folder's watch and the daemon's end.
#[derive(Debug, Clone)]
pub struct LinkHandle(mpsc::Sender<KeeperMail>);

impl LinkHandle {
    /// What access says now; told before the core hears the same change, so a stream whose
    /// handshake ends after it is decided by it.
    pub async fn view(&self, view: AccessView) {
        drop(self.0.send(KeeperMail::View(Box::new(view))).await);
    }

    /// Says `text` to the relay on the link while it is up; lost when it is not, which the one
    /// who said it learns by its own deadline.
    pub async fn say(&self, text: String) {
        drop(self.0.send(KeeperMail::Say(text)).await);
    }

    /// Stops dialling and closes the link and its streams.
    pub async fn stop(&self) {
        drop(self.0.send(KeeperMail::Stop).await);
    }
}
