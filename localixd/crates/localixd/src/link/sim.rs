//! The keeper simulated (AGENTS.md V2): the real keeper task, its link machine, effects and
//! status writes, on tokio's paused clock over a relay whose every dial plays a script the seed
//! rolls ([`relay`]), for four hours of the link's life; every step of the log is held to the
//! model ([`check`]), and each seed is run twice to the same log. One seed replays one run:
//! `LOCALIXD_SIM_SEED=<n> cargo test -p localixd --lib link::sim`. A keeper that spins (a due
//! moment that never passes, a loop that wakes itself) never lets the paused clock move, so each
//! run is bounded by counts, never by real time: at most [`MOST_STEPS`] polls of the keeper's
//! loop and [`MOST_EVENTS`] things seen by the relay; past either, the seed fails with its
//! number.

mod check;
mod relay;

use std::collections::BTreeMap;
use std::future::Future;
use std::path::Path;
use std::pin::Pin;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::task::{Context, Poll};
use std::time::Duration;

use localixd_account::secrets::Secret;
use localixd_contracts::ext::remote::LinkState;
use localixd_contracts::relay::{Admission, RelayUrl};
use localixd_e2e::KeyPair;
use localixd_e2e::device::DeviceKey;
use tokio::sync::{mpsc, watch};
use tokio::time::Instant;

use super::RelaySetup;
use super::keeper::{Running, Setup, start_on};
use crate::account::Renewer;
use crate::log::Logger;
use relay::{Dice, Log, Relay, Seen};

const SEEDS: u64 = 64;
/// How long each run keeps the link.
const HORIZON: Duration = Duration::from_hours(4);
/// The polls of the keeper's loop one run may take: ten times what four hours took at most
/// over the 64 seeds when it was set (1 518, seed 53), so only a spin reaches it.
const MOST_STEPS: u64 = 16_000;
/// The things one run's relay may see, by the same measure (2 057 at most, seed 53).
const MOST_EVENTS: usize = 1 << 15;

/// A keeper to start on `home`: `token` is the account's, `admits` how the machine admits. What it
/// says goes nowhere until the test gives an end of its own.
pub(super) fn setup(
    home: &Path,
    token: watch::Receiver<Option<Secret>>,
    admits: Admission,
) -> Setup {
    Setup {
        home: home.to_path_buf(),
        env: BTreeMap::new(),
        log: Logger::from_env(None),
        mailbox: mpsc::channel(1).0,
        seed: 1,
        relay: RelaySetup {
            relay: RelayUrl::try_from("https://relay.test".to_owned()).unwrap(),
            token,
            identity: Arc::new(KeyPair::from_secret(&[7; 32])),
            device: Arc::new(DeviceKey::from_seed(&[9; 32])),
            trust: None,
            admits,
            renew: Renewer::new(mpsc::channel(1).0),
            state: watch::channel(LinkState::Offline).0,
            find: Arc::new(|_, _| Err(crate::reading::NotFound::Missing)),
            twin: crate::twin::Twin::new(BTreeMap::new(), home.to_path_buf()),
        },
    }
}

/// The keeper's loop, its polls counted; past [`MOST_STEPS`] it ends.
struct Bounded {
    inner: Running,
    steps: Arc<AtomicU64>,
}

impl Future for Bounded {
    type Output = ();

    fn poll(mut self: Pin<&mut Self>, context: &mut Context<'_>) -> Poll<()> {
        if self.steps.fetch_add(1, Ordering::Relaxed) >= MOST_STEPS {
            return Poll::Ready(());
        }
        self.inner.as_mut().poll(context)
    }
}

/// One run of `seed`: the relay's log, in order, or why the run was cut off.
fn run(seed: u64) -> Result<Vec<(u64, Seen)>, String> {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .start_paused(true)
        .build()
        .map_err(|error| error.to_string())?;
    runtime.block_on(async move {
        let home = tempfile::tempdir().unwrap();
        // The account stays signed in for the whole run, and answers a token the relay refused
        // with a fresh one after `RENEW_MS`; its sender lives as long as the run.
        let (account, token) = watch::channel(Some(Secret::new("the-credential".to_owned())));
        let (renew, mut refused) = mpsc::channel::<Secret>(4);
        tokio::spawn(async move {
            let mut fresh = 0_u64;
            while refused.recv().await.is_some() {
                tokio::time::sleep(Duration::from_millis(check::RENEW_MS)).await;
                fresh += 1;
                account.send_replace(Some(Secret::new(format!("the-credential-{fresh}"))));
            }
        });
        let (to, mut from) = mpsc::channel(MOST_EVENTS);
        let log = Log::new(Instant::now(), to);
        let relay = Relay {
            dice: Dice::new(seed),
            log: log.clone(),
        };
        let mut setup = setup(home.path(), token, Admission::Log);
        setup.seed = seed;
        setup.relay.renew = Renewer::new(renew);
        let (link, _desk, running) = start_on(setup, Box::new(relay)).await.unwrap();
        let steps = Arc::new(AtomicU64::new(0));
        let inner = running;
        let running = tokio::spawn(Bounded {
            inner,
            steps: Arc::clone(&steps),
        });
        // A keeper cut off by its bound ends its loop, so the paused clock moves on and the
        // horizon comes; `stop` then reaches no keeper and returns.
        tokio::time::sleep(HORIZON).await;
        link.stop().await;
        running.await.unwrap();
        let steps = steps.load(Ordering::Relaxed);
        if steps > MOST_STEPS {
            return Err(format!("past {MOST_STEPS} polls of the keeper: it spins"));
        }
        if log.overflowed() {
            return Err(format!("past {MOST_EVENTS} events: the keeper spins"));
        }
        let mut events = Vec::new();
        while let Ok(event) = from.try_recv() {
            events.push(event);
        }
        Ok(events)
    })
}

/// [`run`], its seed failed with its number when it was cut off.
fn bounded(seed: u64) -> Vec<(u64, Seen)> {
    run(seed).unwrap_or_else(|why| panic!("seed {seed}: {why}\n(replay: LOCALIXD_SIM_SEED={seed})"))
}

/// One seed run twice and checked: its counts, or why it failed.
fn seeded(seed: u64, stop: u64) -> check::Counts {
    let first = bounded(seed);
    let counts = check::check(&first, stop)
        .unwrap_or_else(|error| panic!("seed {seed}: {error}\n(replay: LOCALIXD_SIM_SEED={seed})"));
    assert_eq!(first, bounded(seed), "seed {seed} replays its run");
    counts
}

#[test]
fn the_keeper_holds_the_link_model_over_seeded_relays() {
    let seeds: Vec<u64> = match std::env::var("LOCALIXD_SIM_SEED") {
        Ok(seed) => vec![seed.parse().unwrap()],
        Err(_) => (0..SEEDS).collect(),
    };
    let stop = u64::try_from(HORIZON.as_millis()).unwrap();
    // Each seed is a run of its own (its own runtime on a paused clock), so the seeds are shared
    // out among threads; a failing one still panics with its seed, and every one is checked.
    let threads = std::thread::available_parallelism()
        .map_or(1, std::num::NonZero::get)
        .min(4);
    let share = seeds.len().div_ceil(threads).max(1);
    let all: Vec<check::Counts> = std::thread::scope(|scope| {
        let runs: Vec<_> = seeds
            .chunks(share)
            .map(|chunk| {
                scope.spawn(move || {
                    chunk
                        .iter()
                        .map(|&seed| seeded(seed, stop))
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        runs.into_iter()
            .flat_map(|run| {
                run.join()
                    .unwrap_or_else(|panic| std::panic::resume_unwind(panic))
            })
            .collect()
    });
    let mut total = check::Counts::default();
    for counts in all {
        total.dials += counts.dials;
        total.ups += counts.ups;
        total.given_up += counts.given_up;
        total.silent += counts.silent;
        total.spares += counts.spares;
    }
    // The relays reached every path the model names: ups, give-ups, silences, spares.
    if std::env::var("LOCALIXD_SIM_SEED").is_err() {
        assert!(total.ups > 0 && total.given_up > 0 && total.silent > 0 && total.spares > 0);
        assert!(total.dials > total.ups, "{total:?}");
    }
}
