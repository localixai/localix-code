//! Pairing and opening over the relay (docs/link.md, "Pairing: `XXpsk3`", "Opening: `IK`"):
//! the machine links once signed in, a browser invited by `localixd devices add` pairs under the
//! code, the key it pinned opens every later stream, a code pairs once, and a revoked device is
//! closed.

use crate::browser::{Attempt, Browser, WITHIN};
use crate::rig::{Rig, is_web_device, ran_ok};
use localixd_conformance::{Failure, Outcome, ensure, serve};
use localixd_e2e::{PairingCode, Psk};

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

/// S1: a code a device made with `_ai.localix/devices/invite` pairs while that device may manage
/// devices, and is no invite once it was revoked: the pairing closes `4403 no_invite`.
pub(crate) fn link_a_code_ends_with_the_device_that_made_it(rig: &mut Rig) -> Outcome {
    let (_browser, mut giver) = rig.paired()?;
    let mut made = || -> Result<PairingCode, Failure> {
        let code = PairingCode::generate().map_err(|error| Failure(error.to_string()))?;
        let keys = code.keys();
        let hex = |byte: &u8| [byte >> 4, byte & 15].map(|half| char::from_digit(half.into(), 16));
        let psk: Option<String> = keys.psk.as_bytes().iter().flat_map(hex).collect();
        let invite = serde_json::json!({
            "nameplate": keys.nameplate.to_string(), "psk": psk, "profile": "owner",
        });
        let answer = giver.request("_ai.localix/devices/invite", &invite)?;
        ensure(answer["result"]["until"].is_string(), || {
            format!("devices/invite: {answer}")
        })?;
        Ok(code)
    };
    let (first, second) = (made()?, made()?);
    let served = Browser::new()?
        .pair(rig.relay.stream()?, &first)?
        .served()?;
    ensure(is_web_device(served.device().as_deref()), || {
        format!("the giver in place: {}", served.initialized)
    })?;
    let device = giver.device().unwrap_or_default();
    ran_ok(
        &rig.command(&["devices", "revoke", &device])?,
        "devices revoke",
    )?;
    let closed = Browser::new()?
        .pair(rig.relay.stream()?, &second)?
        .closed()?;
    ensure(closed.code == 4403 && closed.reason == "no_invite", || {
        format!("the giver revoked: {closed:?}")
    })
}

/// S1: a browser that paired and has not opened its `acp` channel is let in by the files as they
/// are when it does: revoked meanwhile it is closed `4403 revoked`, lowered it has its new role.
pub(crate) fn link_a_silent_pairing_opens_by_the_grant_as_it_is_then(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let paired = |change: &dyn Fn(&str) -> Vec<String>| {
        let code = rig.invite()?;
        let mut browser = Browser::new()?;
        let silent = browser.pair_silently(rig.relay.stream()?, &code)?;
        browser.pinned = Some(silent.daemon);
        // The pairing is done once the browser's key opens a second stream.
        let mut second = None;
        let paired = serve::eventually(WITHIN, || {
            let opened = rig.relay.stream().and_then(|stream| browser.open(stream));
            second = opened.and_then(Attempt::served).ok();
            second.is_some()
        });
        ensure(paired, || "the browser never paired".to_owned())?;
        let mut second = second.ok_or_else(|| Failure("no second stream".into()))?;
        let args = change(&second.device().unwrap_or_default());
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        ran_ok(&rig.command(&args)?, "devices")?;
        // The change's last write reached the core: it held on the stream the core knows.
        if args.contains(&"revoke") {
            second.closed()?;
        } else {
            second.told("_ai.localix/access/changed")?;
        }
        silent.speak()
    };
    let words = |words: &[&str]| words.iter().map(|word| (*word).to_owned()).collect();
    let revoked = paired(&|id| words(&["devices", "revoke", id]))?.closed()?;
    ensure(revoked.code == 4403 && revoked.reason == "revoked", || {
        format!("revoked before it spoke: {revoked:?}")
    })?;
    let lowered = paired(&|id| words(&["devices", "set", id, "--profile", "viewer"]))?.served()?;
    let access = &lowered.initialized["result"]["_meta"]["ai.localix/daemon"]["access"];
    ensure(access["decisions"]["devices.manage"] == "deny", || {
        format!("lowered to viewer before it spoke: {access}")
    })
}
