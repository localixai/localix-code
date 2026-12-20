//! The trust log on the wire (docs/RELAY.md, "Trust log"): the page `GET /v1/log` answers,
//! `{"logId","seq","head","entries":[…],"more"}` or `{"seq":0,"entries":[]}` with no log; the
//! body `POST /v1/log` takes, `{"entry":"<base64url>"}`; its answers `{"seq","head"}` and
//! `{"error":"<reason>"}`; and the link's frames `{"log":{"seq","head"}}` and
//! `{"authOk":{"exp"}}`. Entries travel as base64url without padding, the log's id and head as
//! lowercase hexadecimal.

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use relay_domain::{LogState, Rid};
use serde::Deserialize;
use serde_json::{Value, json};

/// The largest body `POST /v1/log` reads: an entry of 1 KiB in base64url, with room.
pub const LOG_BODY_MOST: usize = 4 * 1024;

/// Lowercase hexadecimal of `bytes`.
fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        for nibble in [b >> 4, b & 0xf] {
            out.push(char::from(
                DIGITS.get(usize::from(nibble)).copied().unwrap_or(b'0'),
            ));
        }
    }
    out
}

/// The page of `state`'s log holding `entries`, with `more` when entries follow it.
#[must_use]
pub fn log_page_json(state: &LogState, entries: &[Vec<u8>], more: bool) -> String {
    let entries: Vec<Value> = entries
        .iter()
        .map(|entry| Value::String(URL_SAFE_NO_PAD.encode(entry)))
        .collect();
    match state.log_id() {
        None => json!({ "seq": 0, "entries": entries }).to_string(),
        Some(log_id) => json!({
            "logId": hex(log_id),
            "seq": state.seq(),
            "head": hex(state.head()),
            "entries": entries,
            "more": more,
        })
        .to_string(),
    }
}

/// `{"seq":N,"head":"<hex>"}`: an entry taken (201), or the tip a stale entry missed (409).
#[must_use]
pub fn log_tip_json(seq: u64, head: &[u8; 32]) -> String {
    json!({ "seq": seq, "head": hex(head) }).to_string()
}

/// Why an entry was refused (400): problem details whose `error` is the reason.
#[must_use]
pub fn log_error_json(reason: &str) -> String {
    crate::problem_json(400, "Bad Request", Some(reason))
}

/// `{"log":{"seq":N,"head":"<hex>"}}`: the log's tip, after `hello` and after every entry.
#[must_use]
pub fn log_frame(seq: u64, head: &[u8; 32]) -> String {
    json!({ "log": { "seq": seq, "head": hex(head) } }).to_string()
}

/// `{"authOk":{"exp":N}}`: a renewing token taken; the link lives until `exp`.
#[must_use]
pub fn auth_ok_frame(exp: u64) -> String {
    json!({ "authOk": { "exp": exp } }).to_string()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EntryBody {
    entry: String,
    rid: Option<String>,
}

/// The entry's bytes of a `POST /v1/log` body, `{"entry":"<base64url>"}`, and the request it
/// finishes when it names one (`"rid"`, 16 bytes as base64url).
#[must_use]
pub fn read_entry_body(body: &[u8]) -> Option<(Vec<u8>, Option<Rid>)> {
    if body.len() > LOG_BODY_MOST {
        return None;
    }
    let body: EntryBody = serde_json::from_slice(body).ok()?;
    let rid = match body.rid {
        Some(rid) => Some(URL_SAFE_NO_PAD.decode(rid).ok()?.try_into().ok()?),
        None => None,
    };
    Some((URL_SAFE_NO_PAD.decode(body.entry).ok()?, rid))
}

#[cfg(test)]
#[path = "log_tests.rs"]
mod tests;
