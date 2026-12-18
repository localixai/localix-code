//! The account's trust log as the relay serves it (`docs/link.md`, "The trust log"): the page
//! `GET /v1/log?after=<seq>` answers, `{"logId","seq","head","entries":[…],"more"}`, or
//! `{"seq":0,"entries":[]}` while the account has no log; the body `POST /v1/log` takes,
//! `{"entry":"<base64url>"}`, and its answers `{"seq","head"}` (taken, or the tip a stale entry
//! missed); the link's frames `{"log":{"seq","head"}}` and `{"auth":"<token>"}`. Reading is
//! strict: anything else is `None`, and the shell treats it as a relay that did not answer.

use localixd_contracts::wire::base64::{decode_url, encode_url};
use serde_json::{Map, Value, json};

use crate::entry::Entry;
use crate::ids::{Hash, LogId};
use crate::log::Head;

/// The most entries one page holds.
pub const PAGE_ENTRIES: usize = 256;

/// One page of the log.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Page {
    /// Where the relay's log stands.
    pub head: Head,
    /// Entries after the place asked for, in order.
    pub entries: Vec<Entry>,
    /// Whether more entries follow this page.
    pub more: bool,
}

/// The fields of `value`, when it is an object with exactly `required` and at most `optional`.
fn fields<'a>(
    value: &'a Value,
    required: &[&str],
    optional: &[&str],
) -> Option<&'a Map<String, Value>> {
    let object = value.as_object()?;
    let known = |key: &String| required.contains(&key.as_str()) || optional.contains(&key.as_str());
    (object.keys().all(known) && required.iter().all(|key| object.contains_key(*key)))
        .then_some(object)
}

/// A place and a head, as `{"seq": N, "head": "<hex>"}` says them.
fn tip(object: &Map<String, Value>) -> Option<(u64, Hash)> {
    Some((
        object.get("seq")?.as_u64()?,
        Hash::parse(object.get("head")?.as_str()?)?,
    ))
}

/// Reads a page of `GET /v1/log`.
#[must_use]
pub fn read_page(body: &[u8]) -> Option<Page> {
    let value: Value = serde_json::from_slice(body).ok()?;
    let object = fields(&value, &["seq", "entries"], &["logId", "head", "more"])?;
    let listed = object.get("entries")?.as_array()?;
    if listed.len() > PAGE_ENTRIES {
        return None;
    }
    let entries = listed
        .iter()
        .map(|entry| Entry::parse(&decode_url(entry.as_str()?).ok()?).ok())
        .collect::<Option<Vec<_>>>()?;
    let more = match object.get("more") {
        Some(more) => more.as_bool()?,
        None => false,
    };
    let head = match object.get("logId") {
        None if object.get("seq")?.as_u64()? == 0 && entries.is_empty() && !more => Head {
            log: None,
            seq: 0,
            head: Hash::ZERO,
        },
        None => return None,
        Some(log) => {
            let (seq, head) = tip(object)?;
            if seq == 0 {
                return None;
            }
            let log = LogId::parse(log.as_str()?)?;
            Head {
                log: Some(log),
                seq,
                head,
            }
        }
    };
    Some(Page {
        head,
        entries,
        more,
    })
}

/// Reads `{"seq","head"}`: `POST /v1/log`'s answer when the entry was taken (201) and when it
/// missed the tip (409).
#[must_use]
pub fn read_tip(body: &[u8]) -> Option<(u64, Hash)> {
    let value: Value = serde_json::from_slice(body).ok()?;
    tip(fields(&value, &["seq", "head"], &[])?)
}

/// Reads `POST /v1/log`'s refusal, `{"error":"<reason>"}` (400).
#[must_use]
pub fn read_error(body: &[u8]) -> Option<String> {
    let value: Value = serde_json::from_slice(body).ok()?;
    let object = fields(&value, &["error"], &[])?;
    object.get("error")?.as_str().map(str::to_owned)
}

/// Reads the link's `{"log":{"seq","head"}}`, the relay's tip after its hello and after every
/// entry.
#[must_use]
pub fn read_log_frame(text: &str) -> Option<(u64, Hash)> {
    let value: Value = serde_json::from_str(text).ok()?;
    let object = fields(&value, &["log"], &[])?;
    tip(fields(object.get("log")?, &["seq", "head"], &[])?)
}

/// `POST /v1/log`'s body for `entry`, with the enrolment request `rid` it finishes when it adds
/// that request's device: the relay writes the add and the request's end in one act.
#[must_use]
pub fn entry_body(entry: &Entry, rid: Option<&crate::sas::Rid>) -> String {
    match rid {
        Some(rid) => json!({ "entry": encode_url(entry.bytes()), "rid": encode_url(rid) }),
        None => json!({ "entry": encode_url(entry.bytes()) }),
    }
    .to_string()
}

/// The link's `{"auth":"<token>"}`, sent after every renewal of the account's token. It holds
/// the token: never logged.
#[must_use]
pub fn auth_frame(token: &str) -> String {
    json!({ "auth": token }).to_string()
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken expectation is the test's failure"
)]
mod tests {
    use super::*;

    #[test]
    fn an_empty_log_reads_as_no_log() {
        let page = read_page(br#"{"seq":0,"entries":[]}"#).unwrap();
        assert_eq!(page.head.log, None);
        assert!(page.entries.is_empty() && !page.more);
        assert_eq!(read_page(br#"{"seq":3,"entries":[]}"#), None);
        assert_eq!(read_page(br#"{"seq":0,"entries":[],"x":1}"#), None);
        assert_eq!(read_page(br#"{"seq":0,"entries":["!"]}"#), None);
        let head = "ab".repeat(32);
        let log_id = "cd".repeat(16);
        let bad = format!(r#"{{"logId":"{log_id}","seq":0,"head":"{head}","entries":[]}}"#);
        assert_eq!(read_page(bad.as_bytes()), None);
    }

    #[test]
    fn the_tips_and_frames_read_strictly() {
        let head = "ab".repeat(32);
        let tip = format!(r#"{{"seq":2,"head":"{head}"}}"#);
        assert_eq!(read_tip(tip.as_bytes()).map(|(seq, _)| seq), Some(2));
        let frame = format!(r#"{{"log":{tip}}}"#);
        assert_eq!(read_log_frame(&frame).map(|(seq, _)| seq), Some(2));
        assert_eq!(read_log_frame(r#"{"log":{"seq":2}}"#), None);
        assert_eq!(
            read_error(br#"{"error":"expired"}"#).as_deref(),
            Some("expired")
        );
        assert_eq!(auth_frame("a.b"), r#"{"auth":"a.b"}"#);
    }

    #[test]
    fn an_add_that_finishes_a_request_names_it() {
        let entry = crate::Log::genesis(
            LogId::from_bytes([1; 16]),
            crate::DeviceRecord::signed(
                &localixd_e2e::device::DeviceKey::from_seed(&[2; 32]),
                &LogId::from_bytes([1; 16]),
                [3; 32],
                crate::Text::new("a", crate::Limit::Name).unwrap(),
                crate::Text::new("linux", crate::Limit::Platform).unwrap(),
            ),
        )
        .sign(&localixd_e2e::device::DeviceKey::from_seed(&[2; 32]));
        let plain: Value = serde_json::from_str(&entry_body(&entry, None)).unwrap();
        assert_eq!(plain.as_object().map(Map::len), Some(1));
        let named: Value = serde_json::from_str(&entry_body(&entry, Some(&[0; 16]))).unwrap();
        assert_eq!(named["rid"], "AAAAAAAAAAAAAAAAAAAAAA");
        assert_eq!(named["entry"], plain["entry"]);
    }
}
