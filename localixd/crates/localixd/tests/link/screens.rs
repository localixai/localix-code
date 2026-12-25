//! The live screen of one of the machine's devices seen from a paired browser
//! (`docs/channels.md`, "Screens"), the devices' program played by a script on the daemon's PATH:
//! refused `403` while the browser may not run a shell here, then carried both ways unread; a
//! program that shows nothing is `502` with its own words, a device's name that is none `400`; and
//! closed as the right to a shell is taken.

use std::os::unix::fs::PermissionsExt as _;

use crate::browser::Session;
use crate::ports::told_the_shell;
use crate::rig::{Rig, ran_ok};
use localixd_channels::{ChannelId, Heard};
use localixd_conformance::{Failure, Outcome, ensure};
use serde_json::json;

/// A view says `on` and then whatever it is told; `nobody` is no device.
const PLAYS: &str = r#"#!/bin/sh
case "$1 $2" in
  "version "*) echo '{"version":"999.0.0"}' ;;
  "list "*) echo '[{"name":"phone","os":"ios","state":"running"}]' ;;
  "view nobody") echo "twin: not_found: no twin named nobody" >&2; exit 3 ;;
  "view "*) printf on; cat ;;
esac
"#;

fn open(web: &mut Session, device: &str) -> Result<ChannelId, Failure> {
    let params = json!({ "device": device }).to_string();
    web.open_stream_raw("screen", params.as_bytes())
}

/// Reads channel `id` until its bytes are `wanted`.
fn hears(web: &mut Session, id: ChannelId, wanted: &[u8]) -> Outcome {
    let mut all = Vec::new();
    while all.len() < wanted.len() {
        let said = web.stream_said()?;
        let Heard::Bytes(from, bytes) = said else {
            return Err(Failure(format!("on the screen: {said:?}")));
        };
        ensure(from == id, || format!("bytes of {from}, not {id}"))?;
        all.extend(bytes);
    }
    ensure(all == wanted, || format!("the screen said {all:?}"))
}

/// The code and reason channel `id` closed with.
fn closed(web: &mut Session, id: ChannelId) -> Result<(u16, String), Failure> {
    loop {
        if let Heard::Closed(from, code, reason) = web.stream_said()? {
            ensure(from == id, || format!("another closed: {from}"))?;
            return Ok((code, reason));
        }
    }
}

pub(crate) fn link_a_browser_sees_and_touches_a_screen_of_the_machine(rig: &mut Rig) -> Outcome {
    let twin = rig.home.bin().join("twin");
    let io = |error: std::io::Error| Failure(format!("the program: {error}"));
    std::fs::write(&twin, PLAYS).map_err(io)?;
    std::fs::set_permissions(&twin, std::fs::Permissions::from_mode(0o700)).map_err(io)?;

    let (_browser, mut web) = rig.paired()?;
    let early = open(&mut web, "phone")?;
    let (code, _) = closed(&mut web, early)?;
    ensure(code == 403, || format!("with no right to a shell: {code}"))?;
    let device = web.device().ok_or_else(|| Failure("no device".into()))?;
    let shell = |list: &str| -> Outcome {
        ran_ok(
            &rig.command(&["devices", list, &device, "terminals.shell"])?,
            "devices",
        )
    };
    shell("allow")?;
    told_the_shell(&mut web, "allow")?;

    let listed = web.request("_ai.localix/screens/list", &json!({}))?;
    let phone = json!([{ "id": "phone", "name": "phone", "os": "ios", "state": "running" }]);
    ensure(listed["result"]["devices"] == phone, || format!("{listed}"))?;
    let away = web.request("_ai.localix/screens/open", &json!({ "id": "phone" }))?;
    ensure(away["error"]["data"]["reason"] == "not-here", || {
        format!("an address of the machine's loopback: {away}")
    })?;

    let bad = open(&mut web, "--force")?;
    let (code, _) = closed(&mut web, bad)?;
    ensure(code == 400, || format!("no device's name: {code}"))?;
    let nobody = open(&mut web, "nobody")?;
    let why = closed(&mut web, nobody)?;
    ensure(why == (502, "no twin named nobody".to_owned()), || {
        format!("a device that is not there: {why:?}")
    })?;

    let id = open(&mut web, "phone")?;
    let said = web.stream_said()?;
    ensure(said == Heard::Accepted(id, Vec::new()), || {
        format!("open: {said:?}")
    })?;
    hears(&mut web, id, b"on")?;
    // A picture is larger than a frame, and what comes back is larger than the pipe holds.
    let much = b"0123456789abcdef".repeat(12_000);
    web.send_bytes(id, &much)?;
    hears(&mut web, id, &much)?;

    shell("deny")?;
    let (code, _) = closed(&mut web, id)?;
    ensure(code == 403, || format!("the right taken: {code}"))
}
