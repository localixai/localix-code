//! A page's own stream to this machine (`docs/link.md`, "The same stream on this machine"): a
//! socket the TCP port upgraded at `/v1/local`, answered as a stream the relay carries is
//! ([`super::answer`]: `IK` under this machine's key, the page's key a device here) and
//! served sealed ([`super::sealed`]). Nothing comes before the handshake, so the handshake is the
//! whole admission; a page that sends no first frame in time is closed within a bound (S6).
//! Nothing a frame holds is ever logged.

use localixd_transport::StreamSocket;
use tokio::sync::mpsc;

use super::answer::{self, Responder};
use super::stream::{Held, Order};

/// Answers the page's handshake and serves its stream until either end or the keeper closes it.
pub(super) async fn serve(
    socket: StreamSocket,
    responder: Responder,
    orders: mpsc::Receiver<Order>,
) {
    let (mut sender, mut frames) = socket.split();
    let mut held = Held::default();
    let answered = answer::in_time(&responder, &mut sender, &mut frames, &mut held).await;
    answer::serve(answered, &responder, (sender, frames, held), orders).await;
}
