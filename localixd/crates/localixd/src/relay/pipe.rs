//! A client of this machine carried to another machine of the account (`localixd acp --machine`,
//! the socket's `?machine=`; `docs/link.md`, "Connecting to a machine"): `IK` to the Noise key the
//! account's trust log holds for it, message 1 carrying where this machine's log stands and the
//! client's `initialize`, message 2 where the other's does; two logs that are not one history
//! stop it (a split). Then each line sealed into one frame and each frame opened into one line,
//! both ways, until either side ends. By account (`docs/link.md`, "Admission by account or by the
//! log") message 1 carries the `initialize` alone, as a browser's does, to the key the relay lists.
//! What cannot be reached is answered to the client's `initialize` as an error, so its client
//! says why rather than a closed connection.

use futures::{SinkExt as _, StreamExt as _};
use localixd_channels::{Dialled, Heard, Refused};
use localixd_contracts::ext::machines::MachineId;
use localixd_e2e::ik::IkInitiator;
use localixd_e2e::wire::Header;
use localixd_e2e::{FrameChannel, FrameOptions, KeyPair, PublicKey, Start};
use localixd_transport::{LineSink, LineStream, Lines, StreamEnd, StreamFrames, StreamSender};
use localixd_trust::{Standing, payload};
use serde_json::{Value, json};
use tokio::time::Instant;

use super::connect::Unreached;
use super::width::{Change, Width};
use crate::trust::TrustHandle;

/// A machine reached: the sealed records both ways and the `acp` channel.
pub(crate) struct Reached {
    channel: FrameChannel,
    dialled: Dialled,
}

/// Why the machine was not reached, as the client's `initialize` is answered.
pub(crate) fn refusal(first: &str, words: &str) -> String {
    let id = serde_json::from_str::<Value>(first)
        .ok()
        .and_then(|asked| asked.get("id").cloned())
        .unwrap_or(Value::Null);
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": { "code": -32603, "message": words },
    })
    .to_string()
}

/// Opens with `IK` to `key` as `identity`, where this machine's log stands and `first` (the
/// client's `initialize`) in message 1: the channel once the machine answered with a log of the
/// same history, or why it did not.
/// By account (`trust` is `None`), message 1 carries the client's `initialize` alone, as a
/// browser's does, and the answer is taken as it is: the relay vouched for the other machine's
/// account and listed its key.
pub(crate) async fn open(
    (sender, frames): (&mut StreamSender, &mut StreamFrames),
    (identity, key): (&KeyPair, &PublicKey),
    (first, trust): (&str, Option<&TrustHandle>),
    device: &MachineId,
) -> Result<Reached, String> {
    let header = Header::Open;
    let prologue = header.prologue();
    let params = trust.map(|trust| payload::answer(&trust.now().log.head()));
    let opening = Dialled::open(params.as_deref().unwrap_or_default(), first.as_bytes());
    let (mut dialled, said) = opening.map_err(|refused| format!("e2e: {refused}"))?;
    let opened = IkInitiator::new(Start::new(identity, &prologue), key)
        .and_then(|start| start.write_first(&said));
    let (awaiting, message) = opened.map_err(|error| format!("e2e: {error}"))?;
    if sender.send(header.frame(&message)).await.is_err() {
        return Err(closed(frames, device));
    }
    let Some(answer) = frames.next().await else {
        return Err(closed(frames, device));
    };
    let (session, theirs) = awaiting
        .read_answer(&answer)
        .map_err(|error| format!("e2e: {error}"))?;
    let params = dialled
        .answered(&theirs)
        .map_err(|unanswered| format!("machine {device}: {unanswered}"))?;
    let channel = session.into_channel(FrameOptions::records());
    if let Some(trust) = trust {
        let theirs = payload::read_answer(&params).ok_or_else(|| {
            format!(
                "machine {device} did not say where its trust log stands: update localixd on it"
            )
        })?;
        if trust.peer(theirs).await == Standing::Split {
            return Err(format!(
                "machine {device} was shown another trust log than this machine: the relay \
                 showed two logs (localixd devices)"
            ));
        }
    }
    Ok(Reached { channel, dialled })
}

/// What a stream closed before the machine answered says.
fn closed(frames: &StreamFrames, device: &MachineId) -> String {
    match frames.ended() {
        Some(StreamEnd::Peer { code: 4400, .. }) => {
            format!("machine {device} has another key than the account's trust log holds for it")
        }
        Some(StreamEnd::Peer { code: 4403, reason }) if reason == "split" => format!(
            "machine {device} was shown another trust log than this machine: the relay showed \
             two logs (localixd devices)"
        ),
        Some(StreamEnd::Peer { code: 4403, .. }) => format!(
            "machine {device} does not let this one in: its trust log does not hold this machine \
             yet"
        ),
        end => Unreached::of_end(end).words(device),
    }
}

/// Carries `client` to the machine and back as messages of the `acp` channel until either side
/// ends, the machine let ahead by what the link holds (`width`).
pub(crate) async fn carry(
    (mut to_client, mut from_client): Lines,
    (mut sender, mut frames): (StreamSender, StreamFrames),
    reached: Reached,
) {
    let Reached {
        channel,
        mut dialled,
    } = reached;
    let (mut sealer, mut opener) = channel.split();
    let (began, mut width) = (Instant::now(), Width::new());
    'carry: loop {
        tokio::select! {
            line = from_client.next() => {
                let Some(Ok(line)) = line else { break };
                let (ask, change) = width.said(began.elapsed());
                fit(&mut dialled, change);
                if says(&mut dialled, &line, ask).is_err() {
                    break;
                }
            }
            frame = frames.next() => {
                let Some(frame) = frame else { break };
                let Ok(body) = opener.open(frame) else { break };
                let Ok(heard) = dialled.receive(&body) else { break };
                fit(&mut dialled, width.came(body.len(), began.elapsed()));
                if heard.contains(&Heard::Pong) {
                    width.ponged(began.elapsed());
                }
                for one in heard {
                    let Some(line) = line_of(one) else { continue };
                    let Ok(line) = line else { break 'carry };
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
}

/// Sends the client's `line`, asking the machine's round trip with it.
fn says(dialled: &mut Dialled, line: &str, ask: bool) -> Result<(), Refused> {
    if ask {
        dialled.ping();
    }
    dialled.send(line.as_bytes())
}

/// The client's line in what was heard, if it is one; an error once the channel ended or sent no
/// text, which ends the client's connection.
fn line_of(heard: Heard) -> Option<Result<String, Over>> {
    match heard {
        Heard::Line(body) => Some(String::from_utf8(body).map_err(|_not_text| Over)),
        Heard::Ended => Some(Err(Over)),
        Heard::Accepted(..)
        | Heard::Bytes(..)
        | Heard::Done(_)
        | Heard::Closed(..)
        | Heard::Pong => None,
    }
}

/// Nothing more comes for the client.
struct Over;

/// Lets the machine's answers as far ahead as `change` says.
fn fit(dialled: &mut Dialled, change: Option<Change>) {
    match change {
        Some(Change::Wider(bytes)) => dialled.widen(bytes),
        Some(Change::Narrower(bytes)) => dialled.narrow(bytes),
        None => {}
    }
}

/// Answers the client's first line with `words` and closes it.
pub(crate) async fn refuse(to_client: &mut LineSink, first: &str, words: &str) {
    drop(to_client.send(refusal(first, words)).await);
    drop(to_client.close().await);
}

/// The client's first line, its `initialize`; none when it closed first.
pub(crate) async fn first_line(from_client: &mut LineStream) -> Option<String> {
    from_client.next().await.and_then(Result::ok)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_machine_not_reached_answers_the_clients_initialize_by_its_id() {
        let first = r#"{"jsonrpc":"2.0","id":7,"method":"initialize","params":{}}"#;
        let said: Value = serde_json::from_str(&refusal(first, "not online")).unwrap();
        assert_eq!(said["id"], 7);
        assert_eq!(said["error"]["code"], -32603);
        assert_eq!(said["error"]["message"], "not online");
        let said: Value = serde_json::from_str(&refusal("not json", "x")).unwrap();
        assert_eq!(said["id"], Value::Null);
    }
}
