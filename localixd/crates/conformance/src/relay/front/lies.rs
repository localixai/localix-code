//! A lying relay's logs (`docs/trust.md`, "What the relay can and cannot do"): it cannot make an
//! entry a device would take, but it can show an older log (`Lie::Rollback`) or keep one log for
//! each device, each taking that device's entries (`Lie::Fork`), or show every device but one a log
//! of another making, which takes their entries (`Lie::Another`). What the relay truly holds is read
//! from its store; what is shown is made from it here: the pages of `GET /v1/log`, the tips a link
//! is told, and a forked log's answer to `POST /v1/log`.

use super::super::Lie;
use super::Front;
use localixd_contracts::wire::base64::{decode_url, encode_url};
use relay_application::TrustStore as _;
use relay_domain::{Entry, Sub};
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};
use std::fmt::Write as _;

/// The most entries a log holds (docs/RELAY.md, "Trust log").
const LOG_MOST: usize = 4096;

/// The lowercase hexadecimal of `bytes`.
fn hex(bytes: &[u8]) -> String {
    bytes.iter().fold(String::new(), |mut out, byte| {
        let _written = write!(out, "{byte:02x}");
        out
    })
}

/// The entries `account`'s log truly holds.
pub(crate) async fn truth(front: &Front, account: &str) -> Vec<Vec<u8>> {
    let read = front.store.entries(&Sub::new(account), 0, LOG_MOST).await;
    read.unwrap_or_default()
}

/// What the lie told now shows `device` of `account`'s log; `None` while the truth is told.
pub(crate) async fn shown(
    front: &Front,
    account: &str,
    device: Option<&str>,
) -> Option<Vec<Vec<u8>>> {
    let lie = front.state().await.lie;
    match lie {
        Some(Lie::Rollback(keep)) => {
            let mut entries = truth(front, account).await;
            entries.truncate(keep);
            Some(entries)
        }
        Some(Lie::Fork | Lie::Another) => {
            let key = (account.to_owned(), forked(front, device).await?);
            let have = front.state().await.forks.get(&key).cloned();
            if let Some(entries) = have {
                return Some(entries);
            }
            let another = front.state().await.another.clone();
            let start = match another.filter(|_| lie == Some(Lie::Another)) {
                Some((entries, _)) => entries,
                None => truth(front, account).await,
            };
            let mut state = front.state().await;
            Some(state.forks.entry(key).or_insert(start).clone())
        }
        Some(Lie::Refused | Lie::SwallowDone | Lie::KeepRemoved) | None => None,
    }
}

/// Whose log of its own `device` is shown and writes to: a fork's each device's, another log's
/// every device's but the one spared (one that has not proved itself on a link is not that one);
/// `None` while it is told the truth.
pub(crate) async fn forked(front: &Front, device: Option<&str>) -> Option<String> {
    let state = front.state().await;
    match (state.lie, &state.another) {
        (Some(Lie::Fork), _) => device.map(str::to_owned),
        (Some(Lie::Another), Some((_, spared))) => {
            (device != Some(spared.as_str())).then(|| "every other".to_owned())
        }
        _ => None,
    }
}

/// The tip of `entries`: their number and the hash of the last, hex (zeros for none).
fn tip(entries: &[Vec<u8>]) -> (usize, String) {
    let head = entries
        .last()
        .map_or_else(|| "0".repeat(64), |last| hex(&Sha256::digest(last)));
    (entries.len(), head)
}

/// The link frame that tells `entries`' tip.
pub(crate) fn tip_frame(entries: &[Vec<u8>]) -> String {
    let (seq, head) = tip(entries);
    json!({ "log": { "seq": seq, "head": head } }).to_string()
}

/// The page of `entries` after `after`, as `GET /v1/log` answers one.
pub(crate) fn page(entries: &[Vec<u8>], after: usize) -> String {
    let Some(genesis) = entries.first() else {
        return json!({ "seq": 0, "entries": [] }).to_string();
    };
    let log_id =
        Entry::parse(genesis).map_or_else(|_| String::new(), |e| hex(&e.unsigned().log_id));
    let (seq, head) = tip(entries);
    let page: Vec<String> = entries.iter().skip(after).map(|e| encode_url(e)).collect();
    json!({ "logId": log_id, "seq": seq, "head": head, "entries": page, "more": false }).to_string()
}

/// `POST /v1/log` of `device` to its own forked log: taken when it follows the fork's tip (`201`
/// and the new tip, told to the device's links by the caller), else the tip it missed (`409`).
pub(crate) async fn post_fork(
    front: &Front,
    account: &str,
    device: Option<&str>,
    body: &[u8],
) -> (u16, String) {
    let entry = serde_json::from_slice::<Value>(body).ok().and_then(|body| {
        body["entry"]
            .as_str()
            .and_then(|text| decode_url(text).ok())
    });
    let Some(entry) = entry else {
        return (400, json!({ "error": "malformed" }).to_string());
    };
    let Some(mut entries) = shown(front, account, device).await else {
        return (409, json!({ "error": "not_forked" }).to_string());
    };
    let follows = Entry::parse(&entry).is_ok_and(|parsed| {
        let (seq, head) = tip(&entries);
        let unsigned = parsed.unsigned();
        usize::try_from(unsigned.seq).is_ok_and(|at| at == seq + 1) && hex(&unsigned.prev) == head
    });
    if !follows {
        let (seq, head) = tip(&entries);
        return (409, json!({ "seq": seq, "head": head }).to_string());
    }
    entries.push(entry);
    let (seq, head) = tip(&entries);
    if let Some(whose) = forked(front, device).await {
        let key = (account.to_owned(), whose);
        front.change(|state| state.forks.insert(key, entries)).await;
    }
    (201, json!({ "seq": seq, "head": head }).to_string())
}
