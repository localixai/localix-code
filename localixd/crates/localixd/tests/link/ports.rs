//! A port of the machine seen from a paired browser (`docs/channels.md`, "Ports"): refused `403`
//! while the device may not run a shell here; once the person allows it (the files read at the
//! open, S1), the browser opens a `tcp` channel to a server listening on the machine's loopback,
//! its bytes reach the server and the server's come back, both ends close; a port with nothing on
//! it is refused `502`, a port number that is no port `400`. A server that closes a connection the
//! browser keeps open is told to it at once, and one that listens on `::1` alone is reached. A port open as the device is denied the
//! shell closes, both its ends.

use std::io::{Read as _, Write as _};
use std::net::TcpListener;

use crate::browser::WITHIN;
use crate::rig::{Rig, ran_ok};
use localixd_channels::Heard;
use localixd_conformance::{Failure, Outcome, ensure};

/// A listener on the machine's loopback; its port.
fn listening() -> Result<(TcpListener, u16), Failure> {
    let listener =
        TcpListener::bind("127.0.0.1:0").map_err(|error| Failure(format!("bind: {error}")))?;
    let port = listener
        .local_addr()
        .map_err(|error| Failure(format!("address: {error}")))?
        .port();
    Ok((listener, port))
}

/// Waits until the daemon told the browser its grant says `decision` of the shell.
pub(crate) fn told_the_shell(web: &mut crate::browser::Session, decision: &str) -> Outcome {
    for _ in 0..100 {
        let changed = web.told("_ai.localix/access/changed")?;
        if changed["access"]["decisions"]["terminals.shell"] == decision {
            return Ok(());
        }
    }
    Err(Failure(format!("the browser's shell was never {decision}")))
}

/// A port with nothing on it: bound, then let go.
fn free_port() -> Result<u16, Failure> {
    let listener =
        TcpListener::bind("127.0.0.1:0").map_err(|error| Failure(format!("bind: {error}")))?;
    listener
        .local_addr()
        .map(|address| address.port())
        .map_err(|error| Failure(format!("address: {error}")))
}

pub(crate) fn link_a_browser_reaches_a_port_of_the_machine(rig: &mut Rig) -> Outcome {
    let (_browser, mut web) = rig.paired()?;
    let (listener, port) = listening()?;
    let io = |what: &str| {
        let what = what.to_owned();
        move |error: std::io::Error| Failure(format!("{what}: {error}"))
    };

    let early = web.open_port(port)?;
    let said = web.stream_said()?;
    ensure(
        matches!(&said, Heard::Closed(id, 403, _) if *id == early),
        || format!("a device that may not run a shell: {said:?}"),
    )?;
    let device = web.device().ok_or_else(|| Failure("no device".into()))?;
    ran_ok(
        &rig.command(&["devices", "allow", &device, "terminals.shell"])?,
        "devices allow",
    )?;
    told_the_shell(&mut web, "allow")?;

    let id = web.open_port(port)?;
    let said = web.stream_said()?;
    ensure(said == Heard::Accepted(id, Vec::new()), || {
        format!("open: {said:?}")
    })?;
    let (mut socket, _) = listener.accept().map_err(io("accept"))?;

    // The browser's bytes reach the server whole, and its end ends the server's reading.
    let page = b"GET / HTTP/1.1\r\nhost: localhost\r\n\r\n".repeat(2000);
    web.send_bytes(id, &page)?;
    web.end_stream(id)?;
    let mut heard = Vec::new();
    socket
        .read_to_end(&mut heard)
        .map_err(io("the server reads"))?;
    ensure(heard == page, || {
        format!("the server heard {} of {} bytes", heard.len(), page.len())
    })?;

    // The server's answer, larger than a channel's window, comes back whole, then its end.
    let answer = page.to_ascii_uppercase().repeat(5);
    socket.write_all(&answer).map_err(io("the server writes"))?;
    drop(socket);
    let mut back = Vec::new();
    loop {
        match web.stream_said()? {
            Heard::Bytes(from, bytes) if from == id => back.extend(bytes),
            Heard::Done(from) if from == id => break,
            other @ (Heard::Line(_)
            | Heard::Ended
            | Heard::Accepted(..)
            | Heard::Bytes(..)
            | Heard::Done(_)
            | Heard::Closed(..)
            | Heard::Pong) => return Err(Failure(format!("on the port: {other:?}"))),
        }
    }
    ensure(back == answer, || {
        format!("the answer: {} bytes of {}", back.len(), answer.len())
    })?;

    let nothing = web.open_port(free_port()?)?;
    let said = web.stream_said()?;
    ensure(
        matches!(&said, Heard::Closed(id, 502, _) if *id == nothing),
        || format!("a port with nothing on it: {said:?}"),
    )?;
    let bad = web.open_stream_raw("tcp", br#"{"port":0}"#)?;
    let said = web.stream_said()?;
    ensure(
        matches!(&said, Heard::Closed(id, 400, _) if *id == bad),
        || format!("port 0: {said:?}"),
    )
}

/// "`END` either way shuts that way of the socket, and is sent as soon as the socket sends no more":
/// a browser keeps a connection for its next request, and the server lets go of it idle.
pub(crate) fn link_a_port_says_its_server_closed_while_the_browser_keeps_it(
    rig: &mut Rig,
) -> Outcome {
    let (_browser, mut web) = rig.paired()?;
    let device = web.device().ok_or_else(|| Failure("no device".into()))?;
    ran_ok(
        &rig.command(&["devices", "allow", &device, "terminals.shell"])?,
        "devices allow",
    )?;
    told_the_shell(&mut web, "allow")?;
    let listener =
        TcpListener::bind("[::1]:0").map_err(|error| Failure(format!("bind ::1: {error}")))?;
    let port = listener
        .local_addr()
        .map_err(|error| Failure(format!("address: {error}")))?
        .port();
    let id = web.open_port(port)?;
    let said = web.stream_said()?;
    ensure(said == Heard::Accepted(id, Vec::new()), || {
        format!("open: {said:?}")
    })?;
    let (socket, _) = listener
        .accept()
        .map_err(|error| Failure(format!("accept: {error}")))?;
    drop(socket);
    let said = web.stream_said()?;
    ensure(said == Heard::Done(id), || {
        format!("the server closed: {said:?}")
    })
}

/// "a port stays open while its device may run a shell here: denied it, the channel is reset `403`
/// and the port's own connection ends" (S1)
pub(crate) fn link_a_port_closes_as_the_shell_is_denied(rig: &mut Rig) -> Outcome {
    let (_browser, mut web) = rig.paired()?;
    let (listener, port) = listening()?;
    let device = web.device().ok_or_else(|| Failure("no device".into()))?;
    let rule = |list: &str| {
        let ran = rig.command(&["devices", list, &device, "terminals.shell"])?;
        ran_ok(&ran, "devices")
    };
    rule("allow")?;
    told_the_shell(&mut web, "allow")?;
    let id = web.open_port(port)?;
    let said = web.stream_said()?;
    ensure(said == Heard::Accepted(id, Vec::new()), || {
        format!("open: {said:?}")
    })?;
    let io = |error: std::io::Error| Failure(format!("the port's socket: {error}"));
    let (mut socket, _) = listener.accept().map_err(io)?;
    socket.set_read_timeout(Some(WITHIN)).map_err(io)?;

    rule("deny")?;
    told_the_shell(&mut web, "deny")?;
    let said = web.stream_said()?;
    ensure(
        matches!(&said, Heard::Closed(closed, 403, _) if *closed == id),
        || format!("the shell denied: {said:?}"),
    )?;
    let mut left = Vec::new();
    let read = socket.read_to_end(&mut left).map_err(io)?;
    ensure(read == 0, || format!("the socket was sent {read} bytes"))
}
