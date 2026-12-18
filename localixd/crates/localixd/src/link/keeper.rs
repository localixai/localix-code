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
use localixd_link::{Control, DialId, Input, Link, StreamEvent, StreamKey};
use tokio::sync::{mpsc, watch};
use tokio::task::{AbortHandle, JoinHandle, JoinSet};
use tokio::time::Instant;

/// Maximum concurrent `/v1/local` streams tracked by the keeper (S6).
const MAX_LOCAL_STREAMS: usize = 128;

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
    /// How the machine admits the account's devices, said in its hello.
    pub admits: localixd_contracts::relay::Admission,
    /// Where the relay's refusal of the token is said, so the account renews it.
    pub renew: Option<crate::account::Renewer>,
    /// Where what the link is doing is published (`crate::remote`).
    pub state: Option<watch::Sender<localixd_contracts::ext::remote::LinkState>>,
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
    /// Whether a stream on this link came with no word of whose it is (an older relay).
    pub(super) unmarked: bool,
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
    pub(super) admits: localixd_contracts::relay::Admission,
    pub(super) renew: Option<crate::account::Renewer>,
    pub(super) state: Option<watch::Sender<localixd_contracts::ext::remote::LinkState>>,
    /// Where dials go and the status file is written.
    pub(super) wire: Box<dyn Wire>,
    /// Tracked `/v1/local` streams and their close handles so shutdown closes them cleanly (S6).
    local_streams: JoinSet<()>,
    local_orders: Vec<mpsc::Sender<Order>>,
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
        admits: setup.admits,
        renew: setup.renew,
        state: setup.state,
        wire,
        local_streams: JoinSet::new(),
        local_orders: Vec::new(),
    };
    // The status file is written once at the start: off, or the link begun.
    let first = token.borrow_and_update().clone();
    match first {
        Some(first) => keeper.follow(Some(first)).await,
        None => keeper.write_status().await,
    }
    let (done_tx, done) = watch::channel(false);
    let running = Box::pin(async move {
        keeper.run(mail, asks, token).await;
        done_tx.send_replace(true);
    });
    Ok((LinkHandle { mail: own, done }, desk, running))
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
        for order in self.local_orders.drain(..) {
            let _closed = order.try_send(Order::Close);
        }
        drop(
            tokio::time::timeout(std::time::Duration::from_secs(2), async {
                while self.local_streams.join_next().await.is_some() {}
            })
            .await,
        );
        self.local_streams.abort_all();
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
            KeeperMail::Unmarked { generation } => {
                if let Some(current) = self.current_of(generation) {
                    current.unmarked = true;
                }
                self.publish_state();
            }
            KeeperMail::Say(text) => self.say(text),
            KeeperMail::Local(socket, via) => {
                while self.local_streams.try_join_next().is_some() {}
                self.local_orders.retain(|tx| !tx.is_closed());
                if self.local_streams.len() >= MAX_LOCAL_STREAMS {
                    let (mut sender, _) = socket.split();
                    sender.close_now(1013, "too many local streams");
                    return;
                }
                let (order_tx, orders) = mpsc::channel(1);
                self.local_orders.push(order_tx);
                let responder = super::answer::Responder {
                    identity: Arc::clone(&self.identity),
                    keeper: self.own.clone(),
                    mailbox: self.mailbox.clone(),
                    log: self.log,
                    trust: self.trust.clone(),
                    via,
                    link: None,
                };
                self.local_streams
                    .spawn(super::local::serve(socket, responder, orders));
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
