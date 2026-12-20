//! `streams`: N clients' streams to their machines, each sending frames of `size` bytes with at
//! most `window` in flight, the machine echoing each back, for `secs` seconds. A frame carries the
//! moment it was sent, so each echo is a round trip: through the relay twice and the machine once.
//! `window` 1 measures the relay's added latency at rest; a larger one, its throughput and the
//! latency under that load. The server's CPU time over the run gives the cores it used.

use crate::clock::{mark, percentile, ratio};
use crate::fleet;
use crate::machine::{Machine, Rig, connect};
use crate::server::Server;
use crate::socket::{Failed, Ws};
use futures_util::{SinkExt as _, StreamExt as _};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Semaphore;
use tokio_tungstenite::tungstenite::{Bytes, Message};

/// The load: frames' size, how many in flight per stream, for how long.
#[derive(Clone, Copy)]
pub(crate) struct Load {
    pub(crate) size: usize,
    pub(crate) window: usize,
    pub(crate) secs: u64,
}

/// What one stream measured: its round trips and the bytes echoed.
type Measured = (Vec<Duration>, u64);

/// The report's lines.
pub(crate) async fn run(
    rig: &Arc<Rig>,
    server: &Server,
    machines: &[Arc<Machine>],
    load: Load,
) -> Result<Vec<String>, Failed> {
    let streams = open_all(rig, machines).await?;
    let base = mark();
    let cpu = server.cpu_secs().await?;
    let tasks: Vec<_> = streams
        .into_iter()
        .map(|ws| tokio::spawn(drive(ws, base, load)))
        .collect();
    let (mut rtts, mut bytes) = (Vec::new(), 0u64);
    for task in tasks {
        let (r, b) = task.await??;
        rtts.extend(r);
        bytes += b;
    }
    let busy = server.cpu_secs().await? - cpu;
    let rss = server.rss_kib().await? / 1024;
    Ok(summary(
        machines.len(),
        load,
        (&mut rtts, bytes),
        (busy, rss),
    ))
}

/// The machines' links placed, then a client's stream to each.
async fn open_all(rig: &Arc<Rig>, machines: &[Arc<Machine>]) -> Result<Vec<Ws>, Failed> {
    let mut fleet = fleet::start(rig, machines, 256);
    fleet.placed(machines.len()).await;
    let mut streams = Vec::with_capacity(machines.len());
    for machine in machines {
        streams.push(connect(rig, machine).await?);
    }
    Ok(streams)
}

fn summary(
    n: usize,
    load: Load,
    (rtts, bytes): (&mut [Duration], u64),
    (busy, rss): (f64, u64),
) -> Vec<String> {
    let mib_s = ratio(bytes, load.secs) / (1024.0 * 1024.0);
    let cores = busy / ratio(load.secs, 1).max(1.0);
    vec![
        format!(
            "streams: {n} x {} B frames, window {}, {} s: {} echoes, {mib_s:.1} MiB/s each way",
            load.size,
            load.window,
            load.secs,
            rtts.len()
        ),
        format!(
            "round trip: p50 {:?} p99 {:?} p99.9 {:?}",
            percentile(rtts, 50),
            percentile(rtts, 99),
            percentile_milli(rtts, 999)
        ),
        format!(
            "server: {cores:.2} cores busy, {rss} MiB resident, {:.0} MiB/s per core",
            mib_s / cores.max(0.01)
        ),
    ]
}

fn percentile_milli(samples: &mut [Duration], per_mille: usize) -> Duration {
    samples.sort_unstable();
    let last = samples.len().saturating_sub(1);
    samples
        .get(last * per_mille / 1000)
        .copied()
        .unwrap_or_default()
}

/// Sends and reads on one stream until `load.secs` have passed since `base`.
async fn drive(ws: Ws, base: Instant, load: Load) -> Result<Measured, Failed> {
    let (mut sink, mut stream) = ws.split();
    let room = Arc::new(Semaphore::new(load.window.max(1)));
    let deadline = Duration::from_secs(load.secs);
    let writer = {
        let room = Arc::clone(&room);
        async move {
            while base.elapsed() < deadline {
                let left = deadline.saturating_sub(base.elapsed());
                let Ok(Ok(permit)) = tokio::time::timeout(left, room.acquire()).await else {
                    break;
                };
                permit.forget();
                let mut frame = vec![0u8; load.size.max(16)];
                let sent = u64::try_from(base.elapsed().as_nanos()).unwrap_or(u64::MAX);
                if let Some(head) = frame.get_mut(..8) {
                    head.copy_from_slice(&sent.to_be_bytes());
                }
                if sink
                    .send(Message::Binary(Bytes::from(frame)))
                    .await
                    .is_err()
                {
                    break;
                }
            }
        }
    };
    let reader = async {
        let (mut rtts, mut bytes) = (Vec::new(), 0u64);
        loop {
            let left = deadline.saturating_sub(base.elapsed());
            let Ok(Some(Ok(Message::Binary(frame)))) =
                tokio::time::timeout(left, stream.next()).await
            else {
                break;
            };
            let sent = frame
                .get(..8)
                .and_then(|h| <[u8; 8]>::try_from(h).ok())
                .map_or(0, u64::from_be_bytes);
            rtts.push(base.elapsed().saturating_sub(Duration::from_nanos(sent)));
            bytes += u64::try_from(frame.len()).unwrap_or(0);
            room.add_permits(1);
        }
        (rtts, bytes)
    };
    let ((), measured) = tokio::join!(writer, reader);
    Ok(measured)
}
