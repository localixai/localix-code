//! The link out to the relay, as `serve` keeps it while the person is signed in: one task, the
//! keeper ([`keeper`]), owns the pure link machine (`localixd-link`) and the invites a browser
//! pairs under (`crate::invites`); which device a browser's key is, each handshake reads anew from
//! access's files (`crate::devices::read_view`, S1); another machine of the account is let in by the account's trust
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

mod answer;
mod asks;
mod control;
mod effects;
pub(crate) mod files;
mod follow;
mod keeper;
mod local;
mod pairing;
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
use localixd_contracts::ids::DeviceId;
use localixd_link::{Control, DialId, StreamEvent, StreamKey};
use tokio::sync::{mpsc, oneshot};

use crate::devices::{KeyRefusal, NotEnrolled};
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
    /// account opening a stream is checked against it. `None` by account, where the log decides
    /// nothing on the link: no frame of it, no stream checked.
    pub trust: Option<crate::trust::TrustHandle>,
    /// How the machine admits the account's devices (`daemon.toml`'s `[relay] admission`).
    pub admits: localixd_contracts::relay::Admission,
    /// Where the relay's refusal of the token is said.
    pub renew: crate::account::Renewer,
    /// Where what the link is doing is published.
    pub state: tokio::sync::watch::Sender<localixd_contracts::ext::remote::LinkState>,
    /// What finds the files a device reads on the go (`crate::files::reading`).
    pub find: crate::reading::Finder,
    /// What shows the screens of this machine's devices (`crate::twin`).
    pub twin: crate::twin::Twin,
}

/// The link as `serve` keeps it: access checked to read, the keeper started, and the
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
    // A file that does not read stops `serve` here, said whole; each handshake reads it anew.
    let (folder, environment) = (home.to_path_buf(), env.clone());
    crate::shell::blocking(move || {
        crate::devices::read_view(&folder, &environment).map_err(|error| error.to_string())
    })
    .await?;
    let setup = Setup {
        home: home.to_path_buf(),
        env: env.clone(),
        log,
        mailbox,
        seed,
        relay,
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
    /// A stream the relay brought on this link said nothing of whose it is: the relay is older
    /// than the word, so nobody is let in by account (`docs/link.md`, "Whose a stream is").
    Unmarked {
        /// The link it came on.
        generation: u64,
    },
    /// A text frame to say to the relay on the link, if it is up (an enrolment's step).
    Say(String),
    /// A device's own stream on the TCP port or the network door, to answer and serve as a
    /// stream of the link, and the way it came.
    Local(localixd_transport::StreamSocket, crate::access_log::Via),
    /// The daemon is ending.
    Stop,
}

/// What a stream's handshake asks the keeper.
#[derive(Debug)]
pub(crate) enum Ask {
    /// Which device a browser's key is, and whether it may connect now, as the files say now.
    Identify {
        /// The browser's static public key.
        key: [u8; 32],
        /// Whose the relay said the stream is: by account, only a member's is let in unknown.
        client: localixd_link::frames::Client,
        /// The device's grant, or why it is refused.
        reply: oneshot::Sender<Result<DeviceGrant, KeyRefusal>>,
    },
    /// A device's grant as the files say now, if it is let in now: a port's open reads it.
    Grant {
        /// The device.
        device: DeviceId,
        /// Its grant; none when it is not let in.
        reply: oneshot::Sender<Option<DeviceGrant>>,
    },
    /// The invite of a nameplate, taken once.
    Invite {
        /// The nameplate, 32 lower-case hex characters.
        nameplate: String,
        /// The invite, if one is held and has not run out.
        reply: oneshot::Sender<Option<HeldInvite>>,
    },
    /// Make a paired browser a device of its invite's profile, while the invite's giver may still
    /// give it.
    Enrol {
        /// The browser's static public key.
        key: [u8; 32],
        /// The name it gave itself.
        name: String,
        /// The invite it paired under.
        invite: HeldInvite,
        /// The new device's grant, or why it could not be made.
        reply: oneshot::Sender<Result<DeviceGrant, NotEnrolled>>,
    },
}

/// The keeper's address, for the folder's watch and the daemon's end.
#[derive(Debug, Clone)]
pub struct LinkHandle {
    pub(crate) mail: mpsc::Sender<KeeperMail>,
    pub(crate) done: tokio::sync::watch::Receiver<bool>,
}

impl LinkHandle {
    /// Says `text` to the relay on the link while it is up; lost when it is not, which the one
    /// who said it learns by its own deadline.
    pub async fn say(&self, text: String) {
        drop(self.mail.send(KeeperMail::Say(text)).await);
    }

    /// Answers and serves a page's own stream that the TCP port upgraded (`/v1/local`) as a
    /// stream of the link is: its handshake says which device it is.
    pub async fn local(
        &self,
        socket: localixd_transport::StreamSocket,
        via: crate::access_log::Via,
    ) {
        drop(self.mail.send(KeeperMail::Local(socket, via)).await);
    }

    /// Stops dialling, closes the link and its streams, and waits boundedly for the keeper to
    /// finish stopping before shutdown proceeds (S6).
    pub async fn stop(&self) {
        drop(self.mail.send(KeeperMail::Stop).await);
        let mut done = self.done.clone();
        drop(
            tokio::time::timeout(
                std::time::Duration::from_secs(3),
                done.wait_for(|finished| *finished),
            )
            .await,
        );
    }
}
