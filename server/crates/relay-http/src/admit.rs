//! The WebSocket half of admission (docs/RELAY.md, "Admission"): the relay's first frame is the
//! challenge; the device's first text frame must be its proof, by the deadline. Pings and pongs
//! may come between; anything else, or nothing in time, closes `4403 proof`.

use crate::relay::Relay;
use crate::socket::{Ws, instant, send};
use futures_util::StreamExt as _;
use relay_application::Admitted;
use relay_domain::{Close, Proven};
use relay_wire::{challenge_frame, read_proof};
use std::time::Duration;
use tokio::time::timeout_at;
use tokio_tungstenite::tungstenite::Message;

/// The account and device of `ws`, proven, or why it is closed.
pub(crate) async fn prove(relay: &Relay, ws: &mut Ws, admitted: Admitted) -> Result<Proven, Close> {
    let challenged = relay.gate.challenge(admitted);
    let deadline = instant(relay.ticks.as_ref(), challenged.deadline());
    let frame = Message::text(challenge_frame(challenged.challenge()));
    if !send(
        ws,
        frame,
        Duration::from_millis(relay.settings.hello.millis()),
    )
    .await
    {
        return Err(Close::Proof);
    }
    loop {
        let Ok(Some(Ok(answer))) = timeout_at(deadline, ws.next()).await else {
            return Err(Close::Proof);
        };
        match answer {
            Message::Text(text) => {
                let (key, signature) = read_proof(&text).ok_or(Close::Proof)?;
                return relay.gate.prove(challenged, &key, &signature);
            }
            Message::Ping(_) | Message::Pong(_) | Message::Frame(_) => {}
            Message::Binary(_) | Message::Close(_) => return Err(Close::Proof),
        }
    }
}
