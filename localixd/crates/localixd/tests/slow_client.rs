//! A slow client beside a fast one (LXD-044, section 2; S6, P2, S1, D6): the real shell and
//! adapters over in-memory transports, on tokio's paused clock. The store's blocking thread holds
//! that clock still, so the test moves it while it waits ([`ticking`]) by the time that really
//! passed: the shell's due moments come as they would, and a slow machine's store writes cost the
//! paused clock what they cost the wall's. Clients that stopped reading are sent every settings
//! change a fast client makes. Checked: the fast client is answered and told every change; a
//! revoked client, reading or not, is sent nothing of what waited for it; a client that stopped
//! reading is cut once it is a bounded way behind, and never holds the others at all.
//! Run with `--nocapture` for the figures (`benches/results/`, D8).

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

use std::future::Future;
use std::time::{Duration, Instant};

use localixd::adapters::{Accepted, Adapters, STANDS_STILL};
use localixd::log::Logger;
use localixd::shell::{self, MAILBOX, Mail};
use localixd::store::{Queues, StoreLink};
use localixd_acp::{BACKLOG, OUTBOX};
use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ids::DeviceId;
use localixd_core::{Core, Input};
use localixd_store::SqliteStore;
use localixd_testkit::boot;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, DuplexStream, Lines, ReadHalf};
use tokio::io::{WriteHalf, duplex, split};
use tokio::sync::mpsc;

/// What a client's transport holds in flight each way: a local socket's buffer.
const PIPE: usize = 64 * 1024;
/// The settings keys filled before the changes, each a value of [`VALUE`] bytes.
const KEYS: usize = 8;
const VALUE: usize = 2 * 1024;
/// Changes before the revocation: fewer than a client may be behind, so no one is cut for it.
const BEFORE: usize = 100;
/// Changes after it, far more than an outbox holds.
const AFTER: usize = 900;
/// How much longer than with no stalled client a change may take on the paused clock: what a slow
/// machine's store writes differ by, less than any wait for a client would be.
const HELD: Duration = Duration::from_millis(250);

/// Runs `future` while moving the paused clock between its polls by the wall time that passed.
/// A fixed step per poll made the clock run ahead of the wall while the store's thread wrote: on a
/// loaded machine a write polled a thousand times read as a second's hold.
async fn ticking<F: Future>(future: F) -> F::Output {
    tokio::pin!(future);
    let mut last = Instant::now();
    loop {
        tokio::select! {
            biased;
            out = &mut future => return out,
            () = tokio::task::yield_now() => {
                let now = Instant::now();
                tokio::time::advance(now.duration_since(last)).await;
                last = now;
            }
        }
    }
}

/// A client's end of an in-memory connection, speaking JSON-RPC lines.
struct Client {
    read: Lines<BufReader<ReadHalf<DuplexStream>>>,
    write: WriteHalf<DuplexStream>,
    next: u64,
}

impl Client {
    /// A connection for `device`, accepted by the shell and initialized.
    async fn open(post: &mpsc::Sender<Mail<Accepted>>, device: &str) -> Self {
        let (daemon, client) = duplex(PIPE);
        let (read, write) = split(daemon);
        let accepted = Accepted {
            lines: localixd_transport::over(read, write, 32 << 20),
            grant: grant(device),
            ends_daemon: false,
            revoke: None,
            regranted: None,
            listener: false,
        };
        post.send(Mail::Open(accepted)).await.unwrap();
        let (read, write) = split(client);
        let mut client = Self {
            read: BufReader::new(read).lines(),
            write,
            next: 0,
        };
        let meta = localixd_contracts::meta::advertisement();
        let init = json!({ "protocolVersion": 2, "capabilities": { "_meta": meta }, "info": { "name": device, "version": "0" } });
        let id = client.send("initialize", init).await;
        client.answer(id).await;
        client
    }

    async fn line(&mut self, message: &Value) {
        let line = format!("{message}\n");
        self.write.write_all(line.as_bytes()).await.unwrap();
    }

    async fn send(&mut self, method: &str, params: Value) -> u64 {
        self.next += 1;
        let id = self.next;
        self.line(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }))
            .await;
        id
    }

    async fn notify(&mut self, method: &str, params: Value) {
        self.line(&json!({ "jsonrpc": "2.0", "method": method, "params": params }))
            .await;
    }

    /// Reads to the answer to `id`; how many settings changes were told before it.
    async fn answer(&mut self, id: u64) -> usize {
        let mut told = 0;
        loop {
            let line = ticking(self.read.next_line()).await.unwrap();
            let message: Value = serde_json::from_str(&line.expect("ended early")).unwrap();
            if message["id"] == json!(id) {
                return told;
            }
            told += usize::from(message["method"] == "_ai.localix/prefs/changed");
        }
    }

    /// Reads up to `most` settings changes; how many came, and whether the connection ended.
    async fn drain(&mut self, most: usize) -> (usize, bool) {
        let mut told = 0;
        while told < most {
            match ticking(self.read.next_line()).await {
                Ok(Some(line)) => told += usize::from(line.contains("prefs/changed")),
                Ok(None) | Err(_) => return (told, true),
            }
        }
        (told, false)
    }

    /// Sets `key` to a value of [`VALUE`] bytes of `fill`; how long the answer took in wall time
    /// and on the paused clock (the shell's waits), and how many changes were told before it.
    async fn set(&mut self, key: &str, fill: &str) -> (Duration, Duration, usize) {
        let (asked, clock) = (Instant::now(), tokio::time::Instant::now());
        let value = json!({ "key": key, "value": fill.repeat(VALUE) });
        let id = self.send("_ai.localix/prefs/set", value).await;
        let told = self.answer(id).await;
        (asked.elapsed(), clock.elapsed(), told)
    }
}

/// The owner's grant, for a device of its own.
fn grant(device: &str) -> DeviceGrant {
    DeviceGrant {
        device: DeviceId::try_from(device.to_owned()).unwrap(),
        name: device.to_owned(),
        ..DeviceGrant::owner()
    }
}

/// What one run measured.
#[derive(Debug, Default)]
struct Report {
    /// Each change's wait after the revocation, from the request to its answer.
    waits: Vec<Duration>,
    /// The longest of them on the paused clock: what the shell's waits for full outboxes cost.
    held: Duration,
    /// The list's and the cancel's answers, with every stalled client behind.
    list: Duration,
    cancel: Duration,
    /// What the revoked client that stopped reading got after its revocation.
    after_revoke: usize,
    /// The most changes a stalled client got before it was cut.
    stalled_got: usize,
}

/// The fast client's changes after the revocation, its list and its cancel, with every stalled
/// client far behind; with the `told` it read before, it is told every change of the run.
async fn changes(fast: &mut Client, report: &mut Report, mut told: usize) {
    for change in 0..AFTER {
        let (wait, held, before) = fast
            .set("lab.k0", if change % 2 == 0 { "a" } else { "b" })
            .await;
        report.waits.push(wait);
        report.held = report.held.max(held);
        told += before;
    }
    let asked = Instant::now();
    let id = fast.send("session/list", json!({})).await;
    told += fast.answer(id).await;
    report.list = asked.elapsed();
    let asked = Instant::now();
    fast.notify("session/cancel", json!({ "sessionId": "none" }))
        .await;
    let id = fast.send("_ai.localix/prefs/get", json!({})).await;
    told += fast.answer(id).await;
    report.cancel = asked.elapsed();
    let all = KEYS + BEFORE + AFTER;
    let (rest, _) = fast.drain(all - told).await;
    assert_eq!(told + rest, all, "the fast client is told every change");
}

/// One run with `stalled` clients that stop reading after `initialize`.
#[expect(
    clippy::cognitive_complexity,
    reason = "over the limit when the lint came (2026-12-23); split when it next changes"
)]
async fn scenario(stalled: usize) -> Report {
    let (post, mailbox) = mpsc::channel(MAILBOX);
    let store = StoreLink::start(SqliteStore::open_in_memory().unwrap(), Queues::Kept);
    let mut adapters = Adapters::new(post.clone(), store, Logger::from_env(Some("off")));
    let shell = tokio::spawn(async move {
        shell::run(Core::new(boot(7)), mailbox, &mut adapters).await;
        adapters.flush().await;
    });
    let mut report = Report::default();
    let mut fast = Client::open(&post, "fast").await;
    let mut told = 0;
    for key in 0..KEYS {
        told += fast.set(&format!("lab.k{key}"), "x").await.2;
    }
    // Opened once every key is full, so every line each is told is as long as the last.
    let mut gone = Client::open(&post, "gone").await;
    let mut victim = Client::open(&post, "victim").await;
    let mut slow = Vec::new();
    for at in 0..stalled {
        slow.push(Client::open(&post, &format!("slow-{at}")).await);
    }
    for change in 0..BEFORE {
        let fill = if change % 2 == 0 { "c" } else { "d" };
        told += fast.set("lab.k1", fill).await.2;
    }
    // Revoked: a reading device and one that stopped reading, each with changes waiting.
    let mut kept = vec![grant("fast")];
    kept.extend((0..stalled).map(|at| grant(&format!("slow-{at}"))));
    post.send(Mail::Input(Input::Grants(kept))).await.unwrap();
    let (_, gone_closed) = gone.drain(usize::MAX).await;
    assert!(gone_closed, "a revoked client is closed");
    let (after_revoke, victim_closed) = victim.drain(usize::MAX).await;
    assert!(
        victim_closed,
        "a revoked client that stopped reading is closed"
    );
    report.after_revoke = after_revoke;

    changes(&mut fast, &mut report, told).await;
    // What they never read has waited long enough.
    tokio::time::advance(STANDS_STILL).await;
    for client in &mut slow {
        let (got, ended) = client.drain(usize::MAX).await;
        assert!(ended, "a client that stopped reading is cut");
        report.stalled_got = report.stalled_got.max(got);
    }
    post.send(Mail::Input(Input::Shutdown)).await.unwrap();
    drop((fast, slow, post));
    ticking(shell).await.unwrap();
    report
}

fn percentile(sorted: &[Duration], at: usize) -> Duration {
    sorted[(sorted.len() - 1) * at / 100]
}

#[tokio::test(flavor = "current_thread", start_paused = true)]
async fn a_stalled_client_is_cut_and_holds_no_one() {
    let mut alone = None;
    for stalled in [0, 1, 2, 8] {
        let mut report = scenario(stalled).await;
        report.waits.sort_unstable();
        let (p50, p99) = (percentile(&report.waits, 50), percentile(&report.waits, 99));
        let max = report.waits.last().copied().unwrap_or_default();
        eprintln!(
            "stalled={stalled} p50={p50:?} p99={p99:?} max={max:?} held={:?} list={:?} cancel={:?} after_revoke={} stalled_got={}",
            report.held, report.list, report.cancel, report.after_revoke, report.stalled_got,
        );
        // What a revoked client still gets is what its transport took before: at most a pipe's
        // worth of lines (about 16.5 KiB each), never the rest that waited for it.
        assert!(
            report.after_revoke <= PIPE / (KEYS * VALUE) + 1,
            "a revoked client got {} changes that waited for it",
            report.after_revoke
        );
        // Nothing waits for a stalled client: what is left is the store's own writes.
        let alone = *alone.get_or_insert(report.held);
        assert!(
            report.held < alone + HELD,
            "the fast client was held {:?}",
            report.held
        );
        // A stalled client is cut once it took nothing for too long, nothing of that written.
        assert!(
            report.stalled_got < OUTBOX + BACKLOG,
            "a stalled client got {} changes",
            report.stalled_got
        );
    }
}
