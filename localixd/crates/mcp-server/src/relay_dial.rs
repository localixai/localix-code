//! Talking to the Localix relay: dialing a computer over `/v1/connect/<device>` with `Noise_IK`
//! end-to-end encryption into an initialized [`ClientHandle`], and listing computers via
//! [`list`].

mod list;

pub(crate) use list::{
    RelayComputer, SETUP_GUIDE, format_computers, list_computers, pick_computer,
};

use std::sync::Arc;
use std::time::Duration;

use futures::{SinkExt as _, StreamExt as _};
use localixd_channels::{Dialled, Heard};
use localixd_contracts::ext::machine::MachineInfoResult;
use localixd_contracts::relay::{PROTOCOL, RECORD_BYTES, RelayUrl, close};
use localixd_e2e::device::DeviceKey;
use localixd_e2e::ik::IkInitiator;
use localixd_e2e::wire::Header;
use localixd_e2e::{FrameChannel, FrameOptions, KeyPair, PublicKey, Start};
use localixd_link::frames;
use localixd_mcp_runner::{ClientHandle, Target};
use localixd_transport::{
    CLIENT_MESSAGE_BYTES, DialError, DialTo, Lines, StreamEnd, StreamFrames, StreamSender,
    dial_stream, over,
};
use serde_json::json;

/// The most one message of a computer's holds, inflated (S6). One process serves every account and a
/// computer is its owner's to change, so it is given less than the daemon takes of a client: room
/// for a file read whole (`FILE_READ_BYTES`, 4 MiB) with every character of it escaped as two.
const COMPUTER_MESSAGE_BYTES: usize = 10 * 1024 * 1024;
/// In-memory duplex buffer size between the Noise bridge tasks and [`ClientHandle`].
const BRIDGE_BUFFER_BYTES: usize = 256 * 1024;
/// Maximum time allowed to dial, handshake, and fetch machine info from one computer.
const DIAL_TIMEOUT: Duration = Duration::from_secs(30);

/// Shared keys held by `code-mcp` to prove relay connections and initiate `Noise_IK`.
#[derive(Clone, Debug)]
pub(crate) struct ServerKeys {
    pub(crate) device: Arc<DeviceKey>,
    pub(crate) noise: Arc<KeyPair>,
}

/// Dials `computer` through `relay`, completes `Noise_IK` with ACP `initialize` in message 1,
/// and fetches `_ai.localix/machine/info`.
pub(crate) async fn dial_computer(
    relay: &RelayUrl,
    keys: &ServerKeys,
    token: &str,
    computer: &RelayComputer,
) -> Result<Target, String> {
    if !computer.online {
        if !computer.remote {
            return Err(format!(
                "computer `{}` has Remote Access turned off; run `localixd remote on` on that \
                 machine or enable Remote Access in Localix Code (Settings -> Computers)",
                computer.name
            ));
        }
        return Err(format!(
            "computer `{}` is offline; open Localix Code or run `localixd serve` on that machine \
             (check with `localixd remote status`)",
            computer.name
        ));
    }
    let Some(peer_noise) = computer.noise else {
        return Err(format!(
            "computer `{}` is missing its encryption key; update localixd",
            computer.name
        ));
    };
    if computer.admission != "account" {
        return Err(format!(
            "computer `{}` uses trust-log admission; set `admission = \"account\"` under \
             `[relay]` in daemon.toml to allow remote MCP access",
            computer.name
        ));
    }
    tokio::time::timeout(
        DIAL_TIMEOUT,
        dial_inner(
            relay,
            keys,
            token,
            computer,
            PublicKey::from_bytes(peer_noise),
        ),
    )
    .await
    .map_err(|_late| format!("computer `{}` did not answer in time", computer.name))?
}

async fn dial_inner(
    relay: &RelayUrl,
    keys: &ServerKeys,
    token: &str,
    computer: &RelayComputer,
    peer_noise: PublicKey,
) -> Result<Target, String> {
    let origin = relay.address();
    let url = relay.connect(&computer.device);
    let admit = |challenge: &str| {
        let raw = frames::challenge(challenge)?;
        let sig = keys.device.prove(&origin, &raw, token).ok()?;
        Some(vec![frames::proof(&keys.device.public(), &sig)])
    };
    let socket = dial_stream(DialTo {
        url: &url,
        bearer: token,
        protocol: PROTOCOL,
        admit: &admit,
        most: RECORD_BYTES,
    })
    .await
    .map_err(|err| format_dial_error(&computer.name, &err))?;
    let (mut sender, mut stream_frames) = socket.split();
    let init_frame = ClientHandle::initialize_frame(1, "code-mcp");
    let header = Header::Open;
    let prologue = header.prologue();
    let (mut dialled, first) =
        Dialled::open_taking((b"", init_frame.as_bytes()), COMPUTER_MESSAGE_BYTES).map_err(
            |refused| format!("e2e handshake with `{}` failed: {refused}", computer.name),
        )?;
    let (awaiting, opening) = IkInitiator::new(Start::new(&keys.noise, &prologue), &peer_noise)
        .and_then(|start| start.write_first(&first))
        .map_err(|error| format!("e2e handshake with `{}` failed: {error}", computer.name))?;
    if sender.send(header.frame(&opening)).await.is_err() {
        return Err(format_closed(&computer.name, &stream_frames));
    }
    let Some(answer) = stream_frames.next().await else {
        return Err(format_closed(&computer.name, &stream_frames));
    };
    let (session, theirs) = awaiting
        .read_answer(&answer)
        .map_err(|error| format!("e2e answer from `{}` failed: {error}", computer.name))?;
    dialled
        .answered(&theirs)
        .map_err(|unanswered| format!("computer `{}`: {unanswered}", computer.name))?;
    let channel = session.into_channel(FrameOptions::records());
    let lines = spawn_noise_bridge(sender, stream_frames, (channel, dialled));
    let client = ClientHandle::attach_initialized(lines, 1)
        .await
        .map_err(|error| {
            format!(
                "ACP initialize on `{}` failed: {}",
                computer.name, error.message
            )
        })?;
    let info: MachineInfoResult = client
        .call_typed("_ai.localix/machine/info", json!({}))
        .await
        .map_err(|error| {
            format!(
                "could not read info of `{}`: {}",
                computer.name, error.message
            )
        })?;
    Ok(Target {
        device_id: Some(computer.device.clone()),
        client,
        info,
        cwd: None,
    })
}

/// The client's lines carried as messages of the `acp` channel, both ways, by one task that owns
/// the channel; it ends when either side does, or when the computer sends a message past
/// [`COMPUTER_MESSAGE_BYTES`].
fn spawn_noise_bridge(
    mut sender: StreamSender,
    mut frames: StreamFrames,
    (channel, mut dialled): (FrameChannel, Dialled),
) -> Lines {
    let (client_io, bridge_io) = tokio::io::duplex(BRIDGE_BUFFER_BYTES);
    let (client_read, client_write) = tokio::io::split(client_io);
    let client_lines = over(client_read, client_write, COMPUTER_MESSAGE_BYTES);
    let (bridge_read, bridge_write) = tokio::io::split(bridge_io);
    let (mut to_client, mut from_client) = over(bridge_read, bridge_write, CLIENT_MESSAGE_BYTES);
    let (mut sealer, mut opener) = channel.split();
    tokio::spawn(async move {
        'carry: loop {
            tokio::select! {
                line = from_client.next() => {
                    let Some(Ok(line)) = line else { break };
                    if dialled.send(line.as_bytes()).is_err() {
                        break;
                    }
                }
                frame = frames.next() => {
                    let Some(frame) = frame else { break };
                    let Ok(body) = opener.open(frame) else { break };
                    let Ok(heard) = dialled.receive(&body) else { break };
                    for one in heard {
                        let body = match one {
                        Heard::Line(body) => body,
                        Heard::Ended => break 'carry,
                        Heard::Accepted(_) | Heard::Bytes(..) | Heard::Done(_) | Heard::Closed(..) => continue,
                    };
                        let Ok(line) = String::from_utf8(body) else { break 'carry };
                        if to_client.send(line).await.is_err() {
                            break 'carry;
                        }
                    }
                }
            }
            while let Some(record) = dialled.next_record() {
                let Ok(frame) = sealer.seal(&record) else {
                    break 'carry;
                };
                if sender.send(frame).await.is_err() {
                    break 'carry;
                }
            }
        }
        sender.close(1000, "").await;
        drop(to_client.close().await);
    });
    client_lines
}

fn format_dial_error(name: &str, error: &DialError) -> String {
    match error {
        DialError::Refused { status: 401 } => "the relay refused the access token (401)".to_owned(),
        DialError::Closed { code } if *code == close::OFFLINE => {
            format!("computer `{name}` is not online for this account")
        }
        DialError::Protocol => localixd_link::PROTOCOL_REFUSED.to_owned(),
        DialError::Refused { .. } | DialError::Closed { .. } | DialError::Failed(_) => {
            format!("could not reach `{name}`: {error}")
        }
    }
}

fn format_closed(name: &str, frames: &StreamFrames) -> String {
    match frames.ended() {
        Some(StreamEnd::Peer { code: 4403, .. }) => format!(
            "computer `{name}` refused remote access (check `[relay] admission = \"account\"` \
             in daemon.toml)"
        ),
        Some(StreamEnd::Peer { code, .. }) if code == close::OFFLINE => {
            format!("computer `{name}` is offline")
        }
        Some(StreamEnd::Peer { code, reason } | StreamEnd::Here { code, reason }) => {
            if reason.is_empty() {
                format!("computer `{name}` closed the stream ({code})")
            } else {
                format!("computer `{name}` closed the stream ({code} {reason})")
            }
        }
        Some(StreamEnd::Failed) | None => format!("connection to `{name}` failed"),
    }
}
