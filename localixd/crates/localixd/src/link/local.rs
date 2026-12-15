//! A page's own stream to this machine (`docs/link.md`, "The same stream on this machine"): a
//! socket the TCP port upgraded at `/v1/local`, answered as a stream the relay carries is
//! ([`super::stream::handshake`]: `IK` under this machine's key, the page's key a device here) and
//! served sealed ([`super::sealed`]). Nothing comes before the handshake, so the handshake is the
//! whole admission; a page that sends no first frame in time is closed. Nothing a frame holds is
//! ever logged.

use std::time::Duration;

use localixd_transport::StreamSocket;
use tokio::sync::mpsc;

use super::answer::{Responder, handshake};
use super::sealed;
use super::stream::Held;

/// How long a page has to send its first handshake message before its socket is closed.
const FIRST_WITHIN: Duration = Duration::from_secs(30);

/// Answers the page's handshake and serves its stream until either end closes it.
pub(super) async fn serve(socket: StreamSocket, responder: Responder) {
    let (mut sender, mut frames) = socket.split();
    let mut held = Held::default();
    let answered = tokio::time::timeout(
        FIRST_WITHIN,
        handshake(&responder, &mut sender, &mut frames, &mut held),
    )
    .await;
    let served = match answered {
        Ok(Some(served)) => served,
        // Refused, and closed with why, by the handshake.
        Ok(None) => return,
        Err(_late) => return sender.close(1008, "no handshake in time").await,
    };
    // Nobody orders a page's stream closed but its own end, so the order's sender is kept for
    // as long as it is served: dropped, it would read as the keeper closing it.
    let (kept, orders) = mpsc::channel(1);
    let to = sealed::To {
        mailbox: responder.mailbox.clone(),
        log: responder.log,
    };
    sealed::serve(sender, frames, held, served, orders, to).await;
    drop(kept);
}
