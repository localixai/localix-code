//! Sending a served stream's records, and closing it: each record sealed and sent while still
//! listening for the reader's failure, the device's revocation (`4403`), the keeper's close and a
//! write that takes too long, so a peer that stopped reading never holds a revocation or a task
//! (S1, S6). Nothing a record holds is ever logged.

use std::time::Duration;

use localixd_core::{Level, Log};
use localixd_e2e::Sealer;
use localixd_e2e::wire::Close;
use localixd_transport::StreamSender;
use tokio::sync::{mpsc, oneshot};

use super::super::stream::Order;
use crate::access_log::AccessEvent;
use crate::log::Logger;

/// Bound on sending a graceful close frame on a stream whose peer stopped reading (S6).
const CLOSE_WITHIN: Duration = Duration::from_secs(2);
/// How long one record may wait for send-buffer room before the stream is closed (S6).
const WRITE_WITHIN: Duration = Duration::from_secs(30);

/// What a send listens to beside its write.
pub(super) struct Ways {
    /// `Ok`: a frame did not open. `Err`: the reading way ended, the device gone.
    pub failure: oneshot::Receiver<()>,
    /// The device revoked, once its connection is the shell's.
    pub revoked: Option<oneshot::Receiver<()>>,
    /// The keeper's word.
    pub orders: mpsc::Receiver<Order>,
    /// The device, for `access.log` when it is revoked.
    pub device: String,
}

/// How a send ended.
pub(super) enum Sent {
    /// Written.
    Written,
    /// The stream is over, closed as it should be.
    Over,
}

/// Seals each record `next` gives and sends it; `Over` once the stream was closed.
pub(super) async fn records(
    sender: &mut StreamSender,
    sealer: &mut Sealer,
    mut next: impl FnMut() -> Option<Vec<u8>>,
    (ways, log): (&mut Ways, &Logger),
) -> Sent {
    while let Some(body) = next() {
        let Ok(frame) = sealer.seal(&body) else {
            close_now(sender, Close::Failed, log);
            return Sent::Over;
        };
        if let Sent::Over = record(sender, frame, ways, log).await {
            return Sent::Over;
        }
    }
    Sent::Written
}

/// How one record's send ended.
enum Outcome {
    Written,
    Close(Close),
    Late,
    Bye,
}

async fn record(sender: &mut StreamSender, frame: Vec<u8>, ways: &mut Ways, log: &Logger) -> Sent {
    let outcome = {
        let sending = sender.send(frame);
        tokio::pin!(sending);
        let late = tokio::time::sleep(WRITE_WITHIN);
        tokio::pin!(late);
        loop {
            tokio::select! {
                biased;
                failed = &mut ways.failure => {
                    break if failed.is_ok() { Outcome::Close(Close::Failed) } else { Outcome::Bye };
                }
                revoked = revoked(&mut ways.revoked) => if revoked {
                    break Outcome::Close(Close::Revoked);
                },
                order = ways.orders.recv() => match order {
                    Some(Order::Adopt) => {}
                    Some(Order::Close) | None => break Outcome::Bye,
                },
                () = &mut late => break Outcome::Late,
                sent = &mut sending => {
                    break if sent.is_ok() { Outcome::Written } else { Outcome::Bye };
                }
            }
        }
    };
    match outcome {
        Outcome::Written => return Sent::Written,
        Outcome::Close(Close::Revoked) => revoke(sender, &ways.device, log),
        Outcome::Close(close) => close_now(sender, close, log),
        Outcome::Late => sender.close_now(1001, "write timed out"),
        Outcome::Bye => sender.close_now(1000, ""),
    }
    Sent::Over
}

/// Resolves `true` once the device is revoked, `false` once that can no longer happen; pending
/// before the device's connection is the shell's.
pub(super) async fn revoked(revoked: &mut Option<oneshot::Receiver<()>>) -> bool {
    let Some(receiver) = revoked.as_mut() else {
        return std::future::pending().await;
    };
    let said = receiver.await.is_ok();
    *revoked = None;
    said
}

/// Closes the stream `4403 revoked` and says so in `access.log`.
pub(super) fn revoke(sender: &mut StreamSender, device: &str, log: &Logger) {
    log.access(&AccessEvent::Revoked {
        device: device.to_owned(),
        reason: "link stream closed".to_owned(),
    });
    close_now(sender, Close::Revoked, log);
}

/// Closes the stream with `close` at once.
pub(super) fn close_now(sender: &mut StreamSender, close: Close, log: &Logger) {
    said(close, log);
    sender.close_now(close.code(), close.reason());
}

/// The stream closed as it ends, waiting a bounded while.
pub(super) async fn end(sender: &mut StreamSender) {
    drop(tokio::time::timeout(CLOSE_WITHIN, sender.close(1000, "")).await);
}

fn said(close: Close, log: &Logger) {
    let said = Log::new(Level::Info, "link.stream_closed")
        .with("code", close.code())
        .with("reason", close.reason());
    log.write(&said);
}
