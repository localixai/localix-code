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
use localixd_contracts::ext::remote::LinkState;
use localixd_contracts::relay::RelayUrl;
use localixd_core::{Level, Log};
use localixd_e2e::KeyPair;
use localixd_link::status::LinkStatus;
use localixd_link::{Control, DialId, Input, Link, StreamEvent, StreamKey};
use tokio::sync::{mpsc, watch};
use tokio::task::{AbortHandle, JoinHandle, JoinSet};

/// Maximum concurrent `/v1/local` streams tracked by the keeper (S6).
const MAX_LOCAL_STREAMS: usize = 128;

use super::answer::Responder;
use super::files;
use super::stream::Order;
use super::wire::{Wire, Wss};
use super::{KeeperMail, LinkHandle, QUEUE, RelaySetup};
use crate::access_log::Via;
use crate::adapters::Mailbox;
use crate::clock::{self, Started};
use crate::invites::{InviteAsk, InviteDesk, Invites};
use crate::log::Logger;
use crate::reading::Finder;
use crate::relay::Admission;
use crate::trust::TrustHandle;
use crate::twin::Twin;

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
    /// What the link runs on, as `serve` made it.
    pub relay: RelaySetup,
}

/// The link as it runs now.
pub(super) struct Current {
    pub(super) generation: u64,
    pub(super) link: Link,
    pub(super) token: Arc<str>,
    pub(super) dials: BTreeMap<DialId, Dial>,
    pub(super) streams: BTreeMap<StreamKey, mpsc::Sender<Order>>,
    /// Whether a stream on this link came with no word of whose it is (an older relay).
    pub(super) unmarked: bool,
}

/// One dial of the link's own socket.
pub(super) struct Dial {
    /// Its task: aborting it gives the dial up, or drops the link.
    pub(super) task: AbortHandle,
    /// Where it takes the frames the daemon says, once its socket is open.
    pub(super) says: mpsc::Sender<String>,
}

pub(super) struct Keeper {
    pub(super) home: PathBuf,
    pub(super) env: BTreeMap<String, String>,
    pub(super) log: Logger,
    pub(super) mailbox: Mailbox,
    pub(super) own: mpsc::Sender<KeeperMail>,
    pub(super) started: Started,
    pub(super) invites: Invites,
    pub(super) status: LinkStatus,
    pub(super) status_path: PathBuf,
    pub(super) relay: RelayUrl,
    pub(super) identity: Arc<KeyPair>,
    /// What finds the files a device reads.
    find: Finder,
    /// What shows the screens of this machine's devices.
    twin: Twin,
    pub(super) admission: Admission,
    pub(super) current: Option<Current>,
    pub(super) generation: u64,
    pub(super) seed: u64,
    pub(super) stopped: bool,
    pub(super) trust: Option<TrustHandle>,
    pub(super) admits: localixd_contracts::relay::Admission,
    pub(super) renew: crate::account::Renewer,
    pub(super) state: watch::Sender<LinkState>,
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
    let at = clock::wall().ok_or_else(|| "the clock is past the year 9999".to_owned())?;
    let (own, mail) = mpsc::channel(QUEUE);
    let (desk, asks) = mpsc::channel(QUEUE);
    let status_path = setup.home.join(files::LINK_STATUS);
    let invites = Invites::new(setup.home.clone());
    let relay = setup.relay;
    let mut token = relay.token;
    let mut keeper = Keeper {
        status: LinkStatus::new(std::process::id(), at),
        home: setup.home,
        env: setup.env,
        log: setup.log,
        mailbox: setup.mailbox,
        own: own.clone(),
        started: Started::begin(),
        invites,
        status_path,
        admission: Admission::new(&relay.relay, relay.device),
        relay: relay.relay,
        identity: relay.identity,
        find: relay.find,
        twin: relay.twin,
        current: None,
        generation: 0,
        seed: setup.seed,
        stopped: false,
        trust: relay.trust,
        admits: relay.admits,
        renew: relay.renew,
        state: relay.state,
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

impl Keeper {
    #[expect(
        clippy::cognitive_complexity,
        reason = "over the limit when the lint came (2026-12-23); split when it next changes"
    )]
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
                    let held = self.invites.add(asked.invite, &asked.by, clock::unix_millis());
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
                () = self.started.sleep_until(due) => self.step(Input::Due).await,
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
                        current.dials.remove(&dial);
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
                let responder = self.responder(via, None);
                self.local_streams
                    .spawn(super::local::serve(socket, responder, orders));
            }
            KeeperMail::Stop => self.stopped = true,
        }
    }

    /// What answers a stream that came by `via`, on the link `link` when the relay brought it.
    pub(super) fn responder(&self, via: Via, link: Option<u64>) -> Responder {
        Responder {
            identity: Arc::clone(&self.identity),
            keeper: self.own.clone(),
            mailbox: self.mailbox.clone(),
            find: Arc::clone(&self.find),
            twin: self.twin.clone(),
            log: self.log,
            trust: self.trust.clone(),
            via,
            link,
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
        let now = self.started.now();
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
        if let Some(dial) = up.and_then(|dial| current.dials.get(&dial)) {
            drop(dial.says.try_send(text));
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
