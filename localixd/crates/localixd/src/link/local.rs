//! A page's own stream to this machine (`docs/link.md`, "The same stream on this machine"): a
//! socket the TCP port upgraded at `/v1/local`, answered as a stream the relay carries is
//! ([`super::stream::handshake`]: `IK` under this machine's key, the page's key a device here) and
//! served sealed ([`super::sealed`]). Nothing comes before the handshake, so the handshake is the
//! whole admission; a page that sends no first frame in time is closed within a bound (S6).
//! Nothing a frame holds is ever logged.

use std::time::Duration;

use localixd_transport::StreamSocket;
use tokio::sync::mpsc;

use super::answer::{Responder, handshake};
use super::sealed;
use super::stream::{Held, Order};

/// How long a page has to send its first handshake message before its socket is closed.
const FIRST_WITHIN: Duration = Duration::from_secs(30);
/// Bound on sending a close frame on handshake timeout (S6).
const CLOSE_WITHIN: Duration = Duration::from_secs(2);

/// Answers the page's handshake and serves its stream until either end or the keeper closes it.
pub(super) async fn serve(
    socket: StreamSocket,
    responder: Responder,
    orders: mpsc::Receiver<Order>,
) {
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
        Err(_late) => {
            drop(
                tokio::time::timeout(CLOSE_WITHIN, sender.close(1008, "no handshake in time"))
                    .await,
            );
            return;
        }
    };
    let to = sealed::To {
        mailbox: responder.mailbox.clone(),
        keeper: responder.keeper.clone(),
        log: responder.log,
    };
    sealed::serve(sender, frames, held, served, orders, to).await;
}
