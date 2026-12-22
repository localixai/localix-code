//! A page's own stream on the machine's TCP port (docs/link.md, "The same stream on this
//! machine"): the stream a relay would carry, opened at `ws://127.0.0.1:<port>/v1/local` with no
//! relay, ticket or token, its handshake the whole admission: a browser of this machine opens as
//! the device it paired as, from any origin; a key that is no device here is refused
//! `4403 unknown_key`, one pinned to another machine `4400 key_mismatch`; and the path takes only
//! an upgrade under the relay's subprotocol.

use crate::browser::{Browser, WITHIN};
use crate::rig::{Rig, ran_ok};
use localixd_conformance::{Closed, Failure, Outcome, Received, StreamEnd, ensure};
use localixd_contracts::relay::RECORD_BYTES;
use localixd_e2e::KeyPair;
use std::io::{Read as _, Write as _};
use std::net::TcpStream;
use std::time::Duration;

/// Any page's origin: the handshake, not the origin, says who the page is.
const ORIGIN: &str = "https://any.page.example";

/// A stream opened on the port, or why not.
fn direct(address: &str) -> Result<StreamEnd, Failure> {
    StreamEnd::direct(address, ORIGIN)?
        .map_err(|status| Failure(format!("/v1/local answered {status}, no upgrade")))
}

/// A browser paired over the relay opens `IK` on the port and is served as the same device,
/// said `via local` in `access.log`.
pub(crate) fn link_local_paired_browser_opens_on_the_port(rig: &mut Rig) -> Outcome {
    let address = rig.listen_locally()?;
    let (browser, paired) = rig.paired()?;
    let opened = browser.open(direct(&address)?)?.served()?;
    ensure(opened.device() == paired.device(), || {
        format!("opened on the port as: {}", opened.initialized)
    })?;
    let device = opened.device().unwrap_or_default();
    let said = std::fs::read_to_string(rig.home.path().join("access.log")).unwrap_or_default();
    let connect = format!(r#""event":"connect","device":"{device}","via":"local""#);
    ensure(said.contains(&connect), || format!("access.log: {said}"))
}

/// S1 on the port: `localixd devices revoke <id>` returned, the page's very next open on
/// `/v1/local` is refused `4403 unknown_key`, with no wait for the daemon's watch.
pub(crate) fn link_local_revoked_then_opened_at_once(rig: &mut Rig) -> Outcome {
    let address = rig.listen_locally()?;
    let (browser, mut paired) = rig.paired()?;
    let device = paired.device().unwrap_or_default();
    let stream = direct(&address)?;
    ran_ok(
        &rig.command(&["devices", "revoke", &device])?,
        "devices revoke",
    )?;
    let next = browser.open(stream)?.closed()?;
    ensure(next.code == 4403 && next.reason == "unknown_key", || {
        format!("the open at once after the revoke: {next:?}")
    })?;
    let closed = paired.closed()?;
    ensure(closed.code == 4403 && closed.reason == "revoked", || {
        format!("the open stream: {closed:?}")
    })
}

/// A key that is no device here, opening to this machine's key, is closed `4403 unknown_key`.
pub(crate) fn link_local_stranger_is_an_unknown_key(rig: &mut Rig) -> Outcome {
    let address = rig.listen_locally()?;
    let (browser, _) = rig.paired()?;
    let mut stranger = Browser::new()?;
    stranger.pinned = browser.pinned;
    let closed = stranger.open(direct(&address)?)?.closed()?;
    ensure(
        closed.code == 4403 && closed.reason == "unknown_key",
        || format!("closed {closed:?}, not 4403 unknown_key"),
    )
}

/// A page that meant another machine (its `IK` to another key) is closed `4400 key_mismatch`, so
/// it goes through the relay instead.
pub(crate) fn link_local_another_machines_key_is_a_mismatch(rig: &mut Rig) -> Outcome {
    let address = rig.listen_locally()?;
    let (browser, _) = rig.paired()?;
    let other = KeyPair::generate().map_err(|error| Failure(error.to_string()))?;
    let closed = browser
        .open_pinned(direct(&address)?, &other.public())?
        .closed()?;
    ensure(
        closed.code == 4400 && closed.reason == "key_mismatch",
        || format!("closed {closed:?}, not 4400 key_mismatch"),
    )
}

/// S6 on the port: a frame past a record's bound (`docs/channels.md`, "Records") is not taken in,
/// before the handshake as through the relay: `1008 message too large`. One of that very size is.
pub(crate) fn link_local_takes_no_frame_past_a_record(rig: &mut Rig) -> Outcome {
    let address = rig.listen_locally()?;
    rig.linked()?;
    // The first byte names an open, so what is taken in whole is answered as an open.
    let sent = |bytes: usize| -> Result<Closed, Failure> {
        let mut stream = direct(&address)?;
        let mut frame = vec![0; bytes];
        frame[0] = 1;
        stream.send(&frame);
        match stream.next(WITHIN)? {
            Received::Closed(closed) => Ok(closed),
            Received::Frame(frame) => Err(Failure(format!("answered {} bytes", frame.len()))),
        }
    };
    let whole = sent(RECORD_BYTES)?;
    ensure(whole.code == 4400 && whole.reason == "key_mismatch", || {
        format!("a record's bound: {whole:?}, not 4400 key_mismatch")
    })?;
    let over = sent(RECORD_BYTES + 1)?;
    ensure(
        over.code == 1008 && over.reason == "message too large",
        || format!("one byte more: {over:?}, not 1008 message too large"),
    )
}

/// An upgrade with no subprotocol, or no upgrade at all, is answered `426`.
pub(crate) fn link_local_needs_the_relays_subprotocol(rig: &mut Rig) -> Outcome {
    let address = rig.listen_locally()?;
    rig.linked()?;
    let upgrade = "GET /v1/local HTTP/1.1\r\nHost: h\r\nUpgrade: websocket\r\n\
                   Connection: Upgrade\r\nSec-WebSocket-Version: 13\r\n\
                   Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n";
    let plain = "GET /v1/local HTTP/1.1\r\nHost: h\r\n\r\n";
    for request in [upgrade, plain] {
        let status = status_of(&address, request)?;
        ensure(status.starts_with("HTTP/1.1 426"), || {
            format!("answered {status:?}, not 426")
        })?;
    }
    Ok(())
}

/// The status line the port answers `request` with.
fn status_of(address: &str, request: &str) -> Result<String, Failure> {
    let failed = |error: std::io::Error| Failure(error.to_string());
    let mut socket = TcpStream::connect(address).map_err(failed)?;
    socket
        .set_read_timeout(Some(Duration::from_secs(10)))
        .map_err(failed)?;
    socket.write_all(request.as_bytes()).map_err(failed)?;
    let mut answer = String::new();
    let _read = socket.read_to_string(&mut answer);
    Ok(answer.lines().next().unwrap_or_default().to_owned())
}
