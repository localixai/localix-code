//! Pairing with another machine of the account by the code its `localixd devices add` showed
//! (`docs/devices.md`, "Another machine of yours"): `XXpsk3` under the code's pre-shared key,
//! the code's nameplate in the clear header (`0x02`), over a connection through the relay, as a
//! browser pairs; this machine's name in message 3. The other machine's answer to a sealed
//! `initialize` is the proof that it took the code, and only then is its key pinned.

use std::time::Duration;

use localixd_contracts::link_e2e::PairingHello;
use localixd_e2e::wire::Header;
use localixd_e2e::xx::XxInitiator;
use localixd_e2e::{FrameChannel, FrameOptions, KeyPair, PairingCode, PublicKey, Start};
use localixd_transport::{StreamEnd, StreamFrames, StreamSender};
use serde_json::{Value, json};

use super::connect::Unreached;

/// How long the whole pairing may take once connected: a machine that does not answer cannot
/// hold the call.
pub(crate) const PAIRING_WITHIN: Duration = Duration::from_secs(30);

/// The most characters of a name in message 3 (`PairingHello`).
const NAME_MOST: usize = 60;

/// How a pairing ended.
#[derive(Debug)]
pub(crate) enum Pairing {
    /// The machine took the code and answered: its key, to pin.
    Paired(PublicKey),
    /// The machine closed the stream before it answered: no invite under the code's nameplate,
    /// or the pre-shared key was not the one it holds.
    NotTaken,
    /// The connection ended or a frame failed.
    Unreached(Unreached),
}

/// What `initialize` says of the pairing daemon.
fn initialize() -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": 0,
        "method": "initialize",
        "params": {
            "protocolVersion": 2,
            "info": { "name": "localixd", "version": env!("CARGO_PKG_VERSION") },
            "capabilities": {},
        },
    })
}

/// This machine's name as message 3 carries it: 1 to 60 characters.
fn hello_name(name: &str) -> String {
    let kept: String = name.trim().chars().take(NAME_MOST).collect();
    if kept.trim().is_empty() {
        "localixd".to_owned()
    } else {
        kept.trim().to_owned()
    }
}

/// Pairs over `(sender, frames)` as `identity`, named `name`, under `code`.
pub(crate) async fn pair(
    (mut sender, mut frames): (StreamSender, StreamFrames),
    identity: &KeyPair,
    name: &str,
    code: &PairingCode,
) -> Pairing {
    let keys = code.keys();
    let header = Header::Pair(keys.nameplate);
    let prologue = header.prologue();
    let first = XxInitiator::new(Start::new(identity, &prologue), &keys.psk)
        .and_then(|start| start.write_first(&[]));
    let (awaiting, first) = match first {
        Ok(first) => first,
        Err(error) => return failed(&error),
    };
    if sender.send(header.frame(&first)).await.is_err() {
        return ended(&frames);
    }
    let Some(second) = frames.next().await else {
        return ended(&frames);
    };
    let hello = PairingHello {
        name: hello_name(name),
    };
    let third = awaiting
        .read_second(&second)
        .and_then(|(confirming, _empty)| {
            let key = confirming.remote_static()?;
            let text = serde_json::to_vec(&hello).unwrap_or_default();
            confirming
                .write_third(&text)
                .map(|(session, third)| (key, session, third))
        });
    let (key, session, third) = match third {
        Ok(third) => third,
        Err(error) => return failed(&error),
    };
    if sender.send(third).await.is_err() {
        return ended(&frames);
    }
    let channel = session.into_channel(FrameOptions::default());
    let outcome = answered((&mut sender, &mut frames), channel).await;
    sender.close(1000, "").await;
    match outcome {
        Ok(true) => Pairing::Paired(key),
        Ok(false) => ended(&frames),
        Err(why) => Pairing::Unreached(Unreached::Failed(why)),
    }
}

fn failed(error: &localixd_e2e::E2eError) -> Pairing {
    Pairing::Unreached(Unreached::Failed(format!("e2e: {error}")))
}

/// Sends `initialize` sealed and opens frames until its answer: whether it came before the end.
async fn answered(
    (sender, frames): (&mut StreamSender, &mut StreamFrames),
    mut channel: FrameChannel,
) -> Result<bool, String> {
    let asked = channel
        .seal(initialize().to_string().as_bytes())
        .map_err(|error| error.to_string())?;
    if sender.send(asked).await.is_err() {
        return Ok(false);
    }
    while let Some(frame) = frames.next().await {
        let body = channel.open(frame).map_err(|error| error.to_string())?;
        let message: Value = serde_json::from_slice(&body.into_vec())
            .map_err(|_not| "the machine sent a frame that is not JSON".to_owned())?;
        if message.get("method").is_none() && message["id"] == json!(0) {
            return Ok(message.get("result").is_some());
        }
    }
    Ok(false)
}

/// What a stream that ended before an answer means: one of the daemon's own closes
/// (`e2e::wire::Close`: 4400 a frame that did not open, 4403 no invite) is a code it did not
/// take; anything else, how the connection ended.
fn ended(frames: &StreamFrames) -> Pairing {
    match frames.ended() {
        Some(StreamEnd::Peer {
            code: 4400 | 4403, ..
        }) => Pairing::NotTaken,
        end => Pairing::Unreached(Unreached::of_end(end)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_in_message_three_is_one_to_sixty_characters() {
        assert_eq!(hello_name("  Studio  "), "Studio");
        assert_eq!(hello_name("   "), "localixd");
        assert_eq!(hello_name(&"a".repeat(80)).chars().count(), 60);
        let hello = PairingHello {
            name: hello_name(&"é".repeat(70)),
        };
        let back: PairingHello =
            serde_json::from_slice(&serde_json::to_vec(&hello).unwrap()).unwrap();
        assert_eq!(back.name, hello.name);
    }
}
