//! Pairing and opening over the relay (docs/link.md, "Pairing: `XXpsk3`", "Opening: `IK`"):
//! the machine links once signed in, a browser invited by `localixd devices add` pairs under the
//! code, the key it pinned opens every later stream, a code pairs once, and a revoked device is
//! closed.

use crate::browser::Browser;
use crate::rig::{Rig, is_web_device, ran_ok};
use localixd_conformance::{Outcome, ensure};
use localixd_e2e::Psk;

/// Signed in, the machine links with its proof and hello; a browser invited by `devices add`
/// pairs as `web-<8 hex>` with the profile `owner`; a second stream opens with `IK` as the same
/// device.
pub(crate) fn link_pair_then_open(rig: &mut Rig) -> Outcome {
    let (browser, paired) = rig.paired()?;
    let dials = rig.relay.dials();
    let link = dials.iter().find(|dial| dial.path == "/v1/link");
    let hello = link.and_then(|dial| dial.hello.as_ref());
    let filled = |name: &str| {
        hello.is_some_and(|hello| hello[name].as_str().is_some_and(|text| !text.is_empty()))
    };
    ensure(
        link.is_some_and(|dial| dial.device.as_ref().is_some_and(|id| id.len() == 32))
            && ["name", "hostname", "version", "noise"]
                .into_iter()
                .all(filled),
        || format!("the link's admission and hello: {dials:?}"),
    )?;
    let device = paired.device();
    ensure(is_web_device(device.as_deref()), || {
        format!("paired as: {}", paired.initialized)
    })?;
    let access = &paired.initialized["result"]["_meta"]["ai.localix/daemon"]["access"];
    ensure(access["decisions"]["devices.manage"] == "allow", || {
        format!("not the owner: {access}")
    })?;
    let granted = std::fs::read_to_string(rig.home.path().join("access.toml")).unwrap_or_default();
    let id = device.clone().unwrap_or_default();
    ensure(granted.contains(&format!("[devices.{id}]")), || {
        format!("access.toml: {granted}")
    })?;
    rig.keep(&paired);
    let opened = browser.open(rig.relay.stream()?)?.served()?;
    ensure(opened.device() == device, || {
        format!("opened as: {}", opened.initialized)
    })?;
    rig.keep(&opened);
    Ok(())
}

/// The pinned key opens stream after stream, each as the one device, with no code again.
pub(crate) fn link_reopen_with_ik(rig: &mut Rig) -> Outcome {
    let (browser, mut paired) = rig.paired()?;
    let device = paired.device();
    paired.stream.close();
    for _ in 0..2 {
        let mut opened = browser.open(rig.relay.stream()?)?.served()?;
        ensure(opened.device() == device, || {
            format!("opened as: {}", opened.initialized)
        })?;
        opened.request("_ai.localix/harnesses/list", &serde_json::json!({}))?;
        rig.keep(&opened);
        opened.stream.close();
    }
    Ok(())
}

/// A pairing under the code's nameplate with another pre-shared key fails `4400 e2e_failed`,
/// and spends the invite: the right key then finds `4403 no_invite`.
pub(crate) fn link_wrong_psk(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let code = rig.invite()?;
    let keys = code.keys();
    let mut browser = Browser::new()?;
    let wrong = Psk::from_bytes([7; 32]);
    let closed = browser
        .pair_with(rig.relay.stream()?, keys.nameplate, &wrong)?
        .closed()?;
    ensure(closed.code == 4400 && closed.reason == "e2e_failed", || {
        format!("a wrong key: {closed:?}")
    })?;
    let retried = browser.pair(rig.relay.stream()?, &code)?.closed()?;
    ensure(
        retried.code == 4403 && retried.reason == "no_invite",
        || format!("the right key after: {retried:?}"),
    )
}

/// `localixd devices revoke <id>` while the browser's stream is open: it closes `4403 revoked`,
/// and the browser's next open is refused `4403 unknown_key` (its key went with the device).
pub(crate) fn link_revoked_device(rig: &mut Rig) -> Outcome {
    let (browser, mut paired) = rig.paired()?;
    let device = paired.device().unwrap_or_default();
    ran_ok(
        &rig.command(&["devices", "revoke", &device])?,
        "devices revoke",
    )?;
    let closed = paired.closed()?;
    ensure(closed.code == 4403 && closed.reason == "revoked", || {
        format!("the open stream: {closed:?}")
    })?;
    // The key went with the device: the next open is a key the daemon does not know.
    let next = browser.open(rig.relay.stream()?)?.closed()?;
    ensure(next.code == 4403 && next.reason == "unknown_key", || {
        format!("the next open: {next:?}")
    })
}

/// S1: `localixd devices revoke <id>` returned, the browser's very next open is refused
/// `4403 unknown_key`, with no wait for the daemon's watch to see the change: the handshake reads
/// the grants anew. The stream that was open is still closed `4403 revoked`.
pub(crate) fn link_revoked_then_opened_at_once(rig: &mut Rig) -> Outcome {
    let (browser, mut paired) = rig.paired()?;
    let device = paired.device().unwrap_or_default();
    // The relay's stream is asked for first, so the open follows the revoke with nothing between.
    let stream = rig.relay.stream()?;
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

/// `access.log` through the relay: the browser paired under its invite, its stream let
/// in, a second one let in by its key, and the open one closed by a revoke, each a line of the
/// browser's device with the Bun daemon's fields.
pub(crate) fn link_access_log(rig: &mut Rig) -> Outcome {
    let (browser, mut paired) = rig.paired()?;
    let device = paired.device().unwrap_or_default();
    let opened = browser.open(rig.relay.stream()?)?.served()?;
    drop(opened);
    ran_ok(
        &rig.command(&["devices", "revoke", &device])?,
        "devices revoke",
    )?;
    paired.closed()?;
    let text = std::fs::read_to_string(rig.home.path().join("access.log")).unwrap_or_default();
    let mine: Vec<serde_json::Value> = text
        .lines()
        .filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok())
        .filter(|entry| entry["device"] == device.as_str())
        .collect();
    let shape: Vec<String> = mine
        .iter()
        .map(|entry| {
            let reason = entry["reason"].as_str().unwrap_or("");
            let reason = if reason.starts_with("invited by ") {
                "invited by"
            } else {
                reason
            };
            format!("{} {} {reason}", entry["event"], entry["via"])
        })
        .collect();
    let want = [
        "\"paired\" \"link\" invited by",
        "\"connect\" \"link\" ",
        "\"connect\" \"link\" ",
        "\"revoked\" null link stream closed",
    ];
    ensure(
        shape.len() >= 4 && shape[..3] == want[..3] && shape.contains(&want[3].to_owned()),
        || format!("access.log of {device}: {shape:?}\n{text}"),
    )
}
