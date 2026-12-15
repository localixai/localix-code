//! The keeper: the one task that owns the link machine and the invites (P2: nothing else touches
//! them, nothing locks); which device a key is, it reads from access's files anew for each
//! handshake (S1). Each step hands the machine what happened with the moment it happened and
//! carries out what it says (`super::effects`); the one timer is for the moment `Link::next_due`
//! names (E5). The account's relay token decides whether a link runs: a sign-in starts one, a
//! refresh only changes the token the next dial carries, and a sign-out stops it, all with no
//! restart; events of a link stopped are told to nobody.

use std::collections::BTreeMap;
use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::Arc;

use localixd_account::secrets::Secret;
use localixd_contracts::ext::devices::INVITE_MS;
use localixd_contracts::relay::RelayUrl;
use localixd_contracts::time::Now;
use localixd_core::{Level, Log};
use localixd_e2e::KeyPair;
use localixd_e2e::device::DeviceKey;
use localixd_link::status::LinkStatus;
use localixd_link::{Control, DialId, Input, Link, Settings, StreamEvent, StreamKey};
use tokio::sync::{mpsc, watch};
use tokio::task::{AbortHandle, JoinHandle};
use tokio::time::Instant;

use super::files;
use super::stream::Order;
use super::wire::{Wire, Wss};
use super::{KeeperMail, LinkHandle, QUEUE};
use crate::adapters::Mailbox;
use crate::invites::{InviteAsk, InviteDesk, Invites};
use crate::log::Logger;
use crate::relay::Admission;
use crate::trust::TrustHandle;

/// What the keeper starts from, as `serve` read it.
pub struct Setup {
    /// The daemon's folder.
    pub home: PathBuf,
    /// The daemon's environment (`HOME` for `~` in `access.toml`).
    pub env: BTreeMap<String, String>,
    /// The log.
    pub log: Logger,
    /// The shell's mailbox, where a served stream becomes a client connection.
    pub mailbox: Mailbox,
    /// The run's seed, for the backoff's jitter (V2).
    pub seed: u64,
    /// The relay `daemon.toml` names.
    pub relay: RelayUrl,
    /// The account's token for the relay as it changes; `None` while signed out.
    pub token: watch::Receiver<Option<Secret>>,
    /// The daemon's Noise key.
    pub identity: Arc<KeyPair>,
    /// The daemon's device key.
    pub device: Arc<DeviceKey>,
    /// The account's trust log, told the link's frames about it; `None` in the keeper's
    /// simulation.
    pub trust: Option<TrustHandle>,
}

/// The link as it runs now.
pub(super) struct Current {
    pub(super) generation: u64,
    pub(super) link: Link,
    pub(super) identity: Arc<KeyPair>,
    pub(super) admission: Admission,
    pub(super) token: Arc<str>,
    pub(super) controls: BTreeMap<DialId, AbortHandle>,
    /// Where each dial takes the frames the daemon says, once its socket is open.
    pub(super) says: BTreeMap<DialId, mpsc::Sender<String>>,
    pub(super) streams: BTreeMap<StreamKey, mpsc::Sender<Order>>,
}

pub(super) struct Keeper {
    pub(super) home: PathBuf,
    pub(super) env: BTreeMap<String, String>,
    pub(super) log: Logger,
    pub(super) mailbox: Mailbox,
    pub(super) own: mpsc::Sender<KeeperMail>,
    pub(super) started: Instant,
    pub(super) invites: Invites,
    pub(super) status: LinkStatus,
    pub(super) status_path: PathBuf,
    pub(super) relay: RelayUrl,
    pub(super) identity: Arc<KeyPair>,
    pub(super) admission: Admission,
    pub(super) current: Option<Current>,
    pub(super) generation: u64,
    pub(super) seed: u64,
    pub(super) stopped: bool,
    pub(super) trust: Option<TrustHandle>,
    /// Where dials go and the status file is written.
    pub(super) wire: Box<dyn Wire>,
}

/// Starts the keeper: the status file says the link is off, then a link is dialled if the person
/// is signed in.
///
/// # Errors
/// A clock past the year 9999.
pub async fn start(setup: Setup) -> Result<(LinkHandle, InviteDesk, JoinHandle<()>), String> {
    let (link, desk, running) = start_on(setup, Box::new(Wss)).await?;
    Ok((link, desk, tokio::spawn(running)))
}

/// The keeper's own loop, for the caller to run: `serve` spawns it, the simulation runs it
/// under a bound on its steps.
pub(super) type Running = Pin<Box<dyn Future<Output = ()> + Send>>;

/// [`start`] on a wire of the caller's, its loop handed back unstarted.
///
/// # Errors
/// As [`start`].
pub(super) async fn start_on(
    setup: Setup,
    wire: Box<dyn Wire>,
) -> Result<(LinkHandle, InviteDesk, Running), String> {
    let at = files::wall().ok_or_else(|| "the clock is past the year 9999".to_owned())?;
    let (own, mail) = mpsc::channel(QUEUE);
    let (desk, asks) = mpsc::channel(QUEUE);
    let status_path = setup.home.join(files::LINK_STATUS);
    let invites = Invites::new(setup.home.clone());
    let mut token = setup.token;
    let mut keeper = Keeper {
        status: LinkStatus::new(std::process::id(), at),
        home: setup.home,
        env: setup.env,
        log: setup.log,
        mailbox: setup.mailbox,
        own: own.clone(),
        started: Instant::now(),
        invites,
        status_path,
        admission: Admission::new(&setup.relay, setup.device),
        relay: setup.relay,
        identity: setup.identity,
        current: None,
        generation: 0,
        seed: setup.seed,
        stopped: false,
        trust: setup.trust,
        wire,
    };
    // The status file is written once at the start: off, or the link begun.
    let first = token.borrow_and_update().clone();
    match first {
        Some(first) => keeper.follow(Some(first)).await,
        None => keeper.write_status().await,
    }
    let running = Box::pin(keeper.run(mail, asks, token));
    Ok((LinkHandle(own), desk, running))
}

/// Runs a small blocking file step on the blocking pool.
pub(super) async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|error| error.to_string())?
}

impl Keeper {
    async fn run(
        mut self,
        mut mail: mpsc::Receiver<KeeperMail>,
        mut asks: mpsc::Receiver<InviteAsk>,
        mut token: watch::Receiver<Option<Secret>>,
    ) {
        let mut following = true;
        while !self.stopped {
            let due = self
                .current
                .as_ref()
                .and_then(|current| current.link.next_due());
            tokio::select! {
                got = mail.recv() => match got {
                    Some(got) => self.mail(got).await,
                    None => break,
                },
                Some(asked) = asks.recv() => {
                    let nameplate = asked.invite.nameplate.as_str().to_owned();
                    let held = self.invites.add(asked.invite, &asked.by, files::unix_millis());
                    if held.is_ok() {
                        let said = super::pairing::announce(&nameplate, INVITE_MS);
                        self.say(said);
                    }
                    drop(asked.reply.send(held));
                }
                changed = token.changed(), if following => {
                    // The account's keeper gone (the daemon ending): no token any more.
                    following = changed.is_ok();
                    let now = if following { token.borrow_and_update().clone() } else { None };
                    self.follow(now).await;
                }
                () = sleep_until(self.started, due) => self.step(Input::Due).await,
            }
        }
        self.stop_current().await;
    }

    /// The machine's clock: milliseconds since the keeper started.
    pub(super) fn now(&self) -> Now {
        Now::from_millis(u64::try_from(self.started.elapsed().as_millis()).unwrap_or(u64::MAX))
    }

    async fn mail(&mut self, mail: KeeperMail) {
        match mail {
            KeeperMail::Control {
                generation,
                dial,
                event,
            } => {
                if let Some(current) = self.current_of(generation) {
                    if matches!(
                        event,
                        Control::Failed(_) | Control::Closed(_) | Control::Ended(_)
                    ) {
                        current.controls.remove(&dial);
                        current.says.remove(&dial);
                    }
                    self.step(Input::Control(dial, event)).await;
                }
            }
            KeeperMail::Stream {
                generation,
                key,
                event,
            } => {
                if let Some(current) = self.current_of(generation) {
                    if matches!(event, StreamEvent::Failed(_) | StreamEvent::Ended) {
                        current.streams.remove(&key);
                    }
                    self.step(Input::Stream(key, event)).await;
                }
            }
            KeeperMail::Ask(ask) => self.answer(ask),
            KeeperMail::Say(text) => self.say(text),
            KeeperMail::Local(socket, via) => {
                let responder = super::answer::Responder {
                    identity: Arc::clone(&self.identity),
                    keeper: self.own.clone(),
                    mailbox: self.mailbox.clone(),
                    log: self.log,
                    trust: self.trust.clone(),
                    via,
                };
                tokio::spawn(super::local::serve(socket, responder));
            }
            KeeperMail::Stop => self.stopped = true,
        }
    }

    /// The link that runs, if `generation` is it: a stopped link's events are nobody's.
    fn current_of(&mut self, generation: u64) -> Option<&mut Current> {
        self.current
            .as_mut()
            .filter(|current| current.generation == generation)
    }

    /// One step of the machine, and what it says carried out.
    pub(super) async fn step(&mut self, input: Input) {
        let now = self.now();
        let Some(current) = self.current.as_mut() else {
            return;
        };
        let mut out = Vec::with_capacity(4);
        current.link.on(now, input, &mut out);
        self.carry(out).await;
    }

    /// Says `text` on the dial that is up; nothing while none is, or while that dial's socket
    /// has a full queue: the keeper never waits on one socket, and whoever said the frame learns
    /// it was lost by its own deadline.
    pub(super) fn say(&self, text: String) {
        let Some(current) = self.current.as_ref() else {
            return;
        };
        let up = current.link.up_dial();
        if let Some(says) = up.and_then(|dial| current.says.get(&dial)) {
            drop(says.try_send(text));
        }
    }

    /// Follows the account's token: a refresh is the token the next dial carries (a link a newer
    /// one replaced stays so), and is said on the link that is up, which the relay holds to it
    /// (`{"auth": …}`); a sign-in starts a link; a sign-out stops it.
    async fn follow(&mut self, token: Option<Secret>) {
        match (token, self.current.as_mut()) {
            (Some(token), Some(current)) => {
                current.token = token.expose().into();
                self.say(localixd_trust::relay::auth_frame(token.expose()));
            }
            (Some(token), None) => self.begin(token.expose().into()).await,
            (None, Some(_)) => {
                self.stop_current().await;
                if let Some(at) = files::wall() {
                    self.status.linked(None, at);
                    self.write_status().await;
                }
                self.log
                    .write(&Log::new(Level::Info, "link.changed").with("link", "off"));
            }
            (None, None) => {}
        }
    }

    /// Starts a link with `token`.
    async fn begin(&mut self, token: Arc<str>) {
        let origin = self.relay.address();
        if let Some(at) = files::wall() {
            self.status.linked(Some(&origin), at);
            self.write_status().await;
        }
        self.log
            .write(&Log::new(Level::Info, "link.changed").with("link", files::host_of(&origin)));
        self.generation = self.generation.wrapping_add(1);
        let settings = Settings::new(self.relay.clone(), self.seed ^ self.generation);
        let mut link = Link::new(settings);
        let mut out = Vec::with_capacity(2);
        link.start(self.now(), &mut out);
        self.current = Some(Current {
            generation: self.generation,
            link,
            identity: Arc::clone(&self.identity),
            admission: self.admission.clone(),
            token,
            controls: BTreeMap::new(),
            says: BTreeMap::new(),
            streams: BTreeMap::new(),
        });
        self.carry(out).await;
    }

    /// Stops the link that runs: no more dials, its socket dropped, its streams closed.
    async fn stop_current(&mut self) {
        self.step(Input::Stop).await;
        if let Some(current) = self.current.take() {
            for (_, control) in current.controls {
                control.abort();
            }
            for (_, orders) in current.streams {
                let _ended = orders.send(Order::Close).await;
            }
        }
    }

    /// Writes the status file as it is now, in order with every write before it.
    pub(super) async fn write_status(&mut self) {
        let (path, text) = (self.status_path.clone(), self.status.text());
        if let Err(error) = self.wire.status(path, text).await {
            let said = Log::new(Level::Warn, "link.status_unwritten").with("error", error);
            self.log.write(&said);
        }
    }
}

/// Waits for the due moment, or forever when nothing is due: no timer is armed then.
async fn sleep_until(started: Instant, due: Option<Now>) {
    match due {
        Some(due) => {
            let at = started + std::time::Duration::from_millis(due.as_millis());
            tokio::time::sleep_until(at).await;
        }
        None => std::future::pending().await,
    }
}
