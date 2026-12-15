//! What the text frames through the front tell, kept for the case: a device's proof names its
//! device (and binds its token to it), a link's hello, the nameplates a machine holds, a renewed
//! token; the relay's first tip on a link admits it. While a lie is told, a link is shown the lie's
//! tip, and a page's enrolment loses its `done` (`Lie::SwallowDone`).

use super::super::Lie;
use super::Kind;
use super::lies::{shown, tip_frame};
use super::pump::Pump;
use localixd_contracts::wire::base64::decode_url;
use serde_json::Value;
use sha2::{Digest as _, Sha256};
use std::fmt::Write as _;

/// The device of an Ed25519 key: the hex of the first 16 bytes of its SHA-256.
fn device_of(key: &str) -> Option<String> {
    let key = decode_url(key).ok()?;
    let digest = Sha256::digest(&key);
    let hex = digest[..16].iter().fold(String::new(), |mut out, byte| {
        let _written = write!(out, "{byte:02x}");
        out
    });
    Some(hex)
}

/// A text frame from the daemon or the page.
pub(super) async fn from_down(pump: &mut Pump, text: &str) {
    let Ok(value) = serde_json::from_str::<Value>(text) else {
        return;
    };
    let (id, kind) = (pump.id, pump.kind.clone());
    let token = pump.token.clone();
    pump.front
        .change(|state| {
            let Some(dial) = state.open.get(&id).map(|open| open.dial) else {
                return;
            };
            if let Some(device) = value["proof"]["key"].as_str().and_then(device_of) {
                let account = state.dials.get(dial).and_then(|dial| dial.account.clone());
                if let (Some(token), Some(account)) = (token, account) {
                    state.tokens.insert(token, (account, device.clone()));
                }
                if let Some(dial) = state.dials.get_mut(dial) {
                    dial.device = Some(device);
                }
            }
            if kind != Kind::Link {
                return;
            }
            if value["hello"].is_object()
                && let Some(dial) = state.dials.get_mut(dial)
            {
                dial.hello = Some(value["hello"].clone());
            }
            if let Some(nameplate) = value["pairing"]["nameplate"].as_str() {
                state.pairings.retain(|(held, _)| held != nameplate);
                state.pairings.push((nameplate.to_owned(), id));
            }
            if let Some(nameplate) = value["paired"].as_str() {
                state.pairings.retain(|(held, _)| held != nameplate);
            }
            if let (Some(token), Some(who)) = (value["auth"].as_str(), state.who(id)) {
                state.tokens.insert(token.to_owned(), who);
            }
        })
        .await;
}

/// A text frame from the relay: what the daemon or page is told, `None` when the socket ends
/// instead.
pub(super) async fn from_up(pump: &mut Pump, text: &str) -> Option<String> {
    let value: Value = serde_json::from_str(text).unwrap_or(Value::Null);
    let id = pump.id;
    if pump.kind == Kind::Link && value["log"].is_object() {
        let who = pump
            .front
            .change(|state| {
                if let Some(open) = state.open.get_mut(&id)
                    && !open.admitted
                {
                    open.admitted = true;
                    state.links += 1;
                }
                state.who(id)
            })
            .await;
        if let Some((account, device)) = who
            && let Some(entries) = shown(&pump.front, &account, Some(&device)).await
        {
            return Some(tip_frame(&entries));
        }
    }
    let swallow = pump.front.state().await.lie == Some(Lie::SwallowDone);
    if pump.kind == Kind::Enroll && swallow && value["enroll"]["done"].is_object() {
        pump.close_down(1000, "").await;
        return None;
    }
    Some(text.to_owned())
}
