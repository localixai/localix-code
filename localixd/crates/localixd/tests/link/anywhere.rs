//! Pairing from anywhere (docs/link.md, "Pairing from anywhere"): a device outside the account
//! with only the code reaches the machine through the relay by the code's nameplate, which the
//! machine says on its link while it holds the invite and withdraws once a pairing takes it; the
//! device then comes back by its key alone. And directly, on the network door, where only such
//! streams are taken.

use crate::browser::Browser;
use crate::rig::{Rig, is_web_device};
use localixd_conformance::{Failure, Outcome, StreamEnd, ensure};
use localixd_e2e::PairingCode;
use std::io::{Read as _, Write as _};
use std::net::TcpStream;
use std::time::Duration;

/// How long the relay may take to hear what the machine says on its link.
const SAID_WITHIN: Duration = Duration::from_secs(10);

/// `devices add` while linked: the machine says the code's nameplate on its link; a stream asked
/// for it pairs, the nameplate is withdrawn (a second ask is refused), and the device opens again
/// by its key as the same device.
pub(crate) fn link_pair_from_anywhere_by_the_nameplate(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let code = rig.invite()?;
    let nameplate = code.keys().nameplate.to_string();
    rig.relay.wait_pairing(&nameplate, true, SAID_WITHIN)?;
    let mut browser = Browser::new()?;
    let paired = browser
        .pair(rig.relay.pair_stream(&nameplate)?, &code)?
        .served()?;
    let device = paired.device();
    ensure(is_web_device(device.as_deref()), || {
        format!("paired as: {}", paired.initialized)
    })?;
    rig.relay.wait_pairing(&nameplate, false, SAID_WITHIN)?;
    ensure(rig.relay.pair_stream(&nameplate).is_err(), || {
        "the nameplate still routes after its pairing".to_owned()
    })?;
    let opened = browser.open(rig.relay.stream()?)?.served()?;
    ensure(opened.device() == device, || {
        format!("came back as: {}", opened.initialized)
    })
}

/// An invite held before the link came up is said once it is up: the relay learns the nameplate
/// it would otherwise never hear.
pub(crate) fn link_pairing_said_again_when_the_link_comes_up(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let code = rig.invite()?;
    let nameplate = code.keys().nameplate.to_string();
    rig.relay.wait_pairing(&nameplate, true, SAID_WITHIN)?;
    rig.relay.restart(0);
    rig.relay.wait_link(2, SAID_WITHIN)?;
    rig.relay.wait_pairing(&nameplate, true, SAID_WITHIN)
}

/// The phone's stream on the door: any origin, since the handshake is the admission.
fn on_the_door(address: &str) -> Result<StreamEnd, Failure> {
    StreamEnd::direct(address, "https://any.page.example")?
        .map_err(|status| Failure(format!("the door answered {status}, no upgrade")))
}

/// With `[listen] door` set, a device with only the code pairs on the door with no relay between,
/// comes back on it by its key as the same device (`access.log` says `via door`), and the door
/// serves nothing but those streams: `/acp` is `404`.
pub(crate) fn link_door_pairs_and_reopens_with_no_relay(rig: &mut Rig) -> Outcome {
    let door = rig.open_door()?;
    rig.linked()?;
    let code = rig.invite()?;
    let mut browser = Browser::new()?;
    let paired = browser.pair(on_the_door(&door)?, &code)?.served()?;
    let device = paired.device();
    ensure(is_web_device(device.as_deref()), || {
        format!("paired as: {}", paired.initialized)
    })?;
    let opened = browser.open(on_the_door(&door)?)?.served()?;
    ensure(opened.device() == device, || {
        format!("came back as: {}", opened.initialized)
    })?;
    let said = std::fs::read_to_string(rig.home.path().join("access.log")).unwrap_or_default();
    let connect = format!(
        r#""event":"connect","device":"{}","via":"door""#,
        device.unwrap_or_default()
    );
    ensure(said.contains(&connect), || format!("access.log: {said}"))?;
    let status = status_of(&door, "GET /acp HTTP/1.1\r\nHost: h\r\n\r\n")?;
    ensure(status.starts_with("HTTP/1.1 404"), || {
        format!("/acp on the door: {status:?}")
    })
}

/// The status line the door answers `request` with.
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

/// `localixd pair` with the door open: a QR code, the code to type and a link that carries the
/// code, the machine's key, the door's address, the relay and the machine's name; the code pairs
/// on the door as the profile `full`, and the key the link carried is the one the handshake
/// proved.
pub(crate) fn link_pair_command_shows_what_a_phone_needs(rig: &mut Rig) -> Outcome {
    let door = rig.open_door()?;
    rig.linked()?;
    let ran = rig.command(&["pair"])?;
    let out = ran.stdout.clone();
    let after = |marker: &str| {
        out.lines()
            .find_map(|line| {
                line.split_once(marker)
                    .map(|(_, rest)| rest.trim().to_owned())
            })
            .ok_or_else(|| Failure(format!("no {marker:?} in: {ran:?}")))
    };
    let code = after("type the code there: ")?;
    let link = after("open this link on the phone: ")?;
    ensure(out.contains('█'), || format!("no QR code drawn: {out}"))?;
    let code = PairingCode::parse(&code).map_err(|error| Failure(error.to_string()))?;
    let relay = rig.relay.url().replace(':', "%3A").replace('/', "%2F");
    let wanted = [
        format!("code={}", code.to_string().replace('-', "")),
        format!("at={}", door.replace(':', "%3A")),
        format!("via={relay}"),
    ];
    ensure(
        link.starts_with("localix://pair?v=1&") && wanted.iter().all(|part| link.contains(part)),
        || format!("the link: {link}, wanted {wanted:?}"),
    )?;
    let mut browser = Browser::new()?;
    let paired = browser.pair(on_the_door(&door)?, &code)?.served()?;
    let access = &paired.initialized["result"]["_meta"]["ai.localix/daemon"]["access"];
    ensure(
        access["decisions"]["devices.manage"] == "deny"
            && access["decisions"]["sessions.prompt"] == "allow",
        || format!("not full: {access}"),
    )?;
    let pinned = browser.pinned.map_or([0; 32], |key| *key.as_bytes());
    let key = localixd_contracts::wire::base64::encode_url(&pinned);
    ensure(link.contains(&format!("key={key}&")), || {
        format!("the link's key is not the one proved: {link}")
    })
}
