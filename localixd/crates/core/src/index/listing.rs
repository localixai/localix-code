//! The list's order and its pages: newest first by last activity, then by id, so the order is
//! total; a page's cursor is the last session it gave, written as base64url of
//! `{"u":updatedAt,"i":id}`, and the next page starts after it wherever the list moved meanwhile: a
//! session that moved to the top is told by `_ai.localix/sessions/changed`, so a cursor never
//! repeats one nor skips one that stayed.

use std::cmp::Ordering;

use localixd_contracts::access::PathFlavor;
use localixd_contracts::acp::Error;
use localixd_contracts::ids::SessionId;
use serde::{Deserialize, Serialize};

use super::moment;

/// How many sessions one page of `session/list` holds: read from memory, so pages are cheap.
pub(crate) const LIST_PAGE: usize = 200;

/// Where a session stands in the list.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Key {
    /// Cached UTC instant of `updated_at`, computed once so `Ord::cmp` never re-parses ISO 8601.
    millis: Option<u64>,
    /// Its last activity, ISO 8601 (ordered by UTC instant, then text and id).
    pub(crate) updated_at: String,
    /// Our id.
    pub(crate) id: SessionId,
}

impl Key {
    pub(crate) fn new(updated_at: String, id: SessionId) -> Self {
        let millis = moment::unix_millis(&updated_at);
        Self {
            millis,
            updated_at,
            id,
        }
    }
}

impl Ord for Key {
    /// Newest first by UTC instant (valid moments before missing/unparseable); ties broken by
    /// text and id so the order is total and consistent with `Eq`.
    fn cmp(&self, other: &Self) -> Ordering {
        other
            .millis
            .cmp(&self.millis)
            .then_with(|| other.updated_at.cmp(&self.updated_at))
            .then_with(|| other.id.as_str().cmp(self.id.as_str()))
    }
}

impl PartialOrd for Key {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

/// The cursor's JSON, its fields in this order (`u`, then `i`): the cursor's format.
#[derive(Serialize, Deserialize)]
struct Written {
    u: String,
    i: String,
}

const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// `bytes` as unpadded base64url, as Node's `toString('base64url')`.
fn base64url(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let at = |index: usize| u32::from(chunk.get(index).copied().unwrap_or(0));
        let triple = (at(0) << 16) | (at(1) << 8) | at(2);
        for place in 0..=chunk.len() {
            let six = (triple >> (18 - 6 * place)) & 63;
            let index = usize::try_from(six).unwrap_or(0);
            out.push(char::from(ALPHABET.get(index).copied().unwrap_or(b'A')));
        }
    }
    out
}

/// Unpadded base64url back to bytes; none for any other text.
fn unbase64url(text: &str) -> Option<Vec<u8>> {
    if text.len() % 4 == 1 {
        return None;
    }
    let mut out = Vec::with_capacity(text.len() * 3 / 4);
    let (mut bits, mut held) = (0_u32, 0_u32);
    for byte in text.bytes() {
        let six = u32::try_from(ALPHABET.iter().position(|letter| *letter == byte)?).ok()?;
        bits = (bits << 6) | six;
        held += 6;
        if held >= 8 {
            held -= 8;
            out.push(u8::try_from((bits >> held) & 0xff).ok()?);
        }
    }
    // What is left over must be the zero padding of the last byte.
    (bits & ((1 << held) - 1) == 0).then_some(out)
}

/// The cursor of a page that ends at `key`.
pub(crate) fn encode(key: &Key) -> String {
    let written = Written {
        u: key.updated_at.clone(),
        i: key.id.as_str().to_owned(),
    };
    base64url(
        serde_json::to_string(&written)
            .unwrap_or_default()
            .as_bytes(),
    )
}

/// The place a cursor this daemon gave names.
///
/// # Errors
/// `-32602` (Invalid params) for any other text.
pub(crate) fn decode(text: &str) -> Result<Key, Error> {
    unbase64url(text)
        .and_then(|bytes| serde_json::from_slice::<Written>(&bytes).ok())
        .map(|written| Key::new(written.u, SessionId::new(written.i)))
        .ok_or_else(|| {
            Error::invalid_params().data(
                serde_json::json!({ "cursor": text, "reason": "not a cursor this daemon gave" }),
            )
        })
}

/// Whether a session in `cwd` belongs under `folder`: the folder itself or one inside it by
/// whole components, as this machine writes paths. A project's sessions are those whose folder
/// its folder holds (D87); the client gives each to the project of the longest such folder.
pub(crate) fn under_folder(cwd: &str, folder: &str, paths: PathFlavor) -> bool {
    cwd == folder || paths.within(cwd, folder)
}

/// A page of `sorted` (newest first, already after the cursor and filtered): at most `size`
/// long, and its cursor when more follow.
pub(crate) fn page_of<'row, T: 'row>(
    sorted: impl Iterator<Item = (&'row Key, T)>,
    size: usize,
) -> (Vec<T>, Option<String>) {
    let mut page = Vec::with_capacity(size.min(LIST_PAGE));
    let mut last: Option<&Key> = None;
    for (key, item) in sorted {
        if page.len() == size {
            return (page, last.map(encode));
        }
        last = Some(key);
        page.push(item);
    }
    (page, None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64url_is_nodes() {
        assert_eq!(
            base64url(b"{\"u\":\"x\",\"i\":\"y\"}"),
            "eyJ1IjoieCIsImkiOiJ5In0"
        );
        assert_eq!(base64url(b"a"), "YQ");
        assert_eq!(base64url(b"ab"), "YWI");
        assert_eq!(unbase64url("YWI").as_deref(), Some(&b"ab"[..]));
        assert_eq!(unbase64url("YWJ"), None, "leftover bits not zero");
        assert_eq!(unbase64url("Y"), None);
        assert_eq!(unbase64url("YW+"), None);
    }

    #[test]
    fn a_cursor_decodes_to_what_it_encoded() {
        let key = Key::new(
            "2026-11-28T10:00:00.000Z".to_owned(),
            SessionId::new("s-1".to_owned()),
        );
        assert_eq!(decode(&encode(&key)).ok(), Some(key));
    }

    #[test]
    fn mixed_iso_formats_and_missing_moments_sort_by_utc_instant() {
        let key = |u: &str, id: &str| Key::new(u.to_owned(), SessionId::new(id.to_owned()));
        let mut keys = [
            key("", "missing"),
            key("2026-12-18T11:00:00+02:00", "offset-0900"),
            key("2026-12-18T09:05:20Z", "whole-sec"),
            key("2026-12-18T09:05:20.500Z", "half-sec"),
            key("2026-12-18T09:05:20.944246941Z", "nanos"),
        ];
        keys.sort();
        let ids: Vec<&str> = keys.iter().map(|item| item.id.as_str()).collect();
        assert_eq!(
            ids,
            ["nanos", "half-sec", "whole-sec", "offset-0900", "missing"]
        );
    }
}
