//! The list's order and its pages: newest first by last activity, then by id, so the order is
//! total; a page's cursor is the last session it gave, written as base64url of
//! `{"u":updatedAt,"i":id}`, and the next page starts after it wherever the list moved meanwhile: a
//! session that moved to the top is told by `_ai.localix/sessions/changed`, so a cursor never
//! repeats one nor skips one that stayed.

use std::cmp::Ordering;

use localixd_contracts::access::PathFlavor;
use localixd_contracts::acp::Error;
use localixd_contracts::ids::SessionId;
use localixd_contracts::wire::base64::{decode_url, encode_url};
use serde::{Deserialize, Serialize};

/// How many sessions one page of `session/list` holds: read from memory, so pages are cheap.
pub(crate) const LIST_PAGE: usize = 200;

/// Where a session stands in the list.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Key {
    /// Its last activity as the daemon writes a moment, or whatever a cursor given back says: the
    /// text sorts as the moments do.
    pub(crate) updated_at: String,
    /// Our id.
    pub(crate) id: SessionId,
}

impl Key {
    pub(crate) fn new(updated_at: String, id: SessionId) -> Self {
        Self { updated_at, id }
    }
}

impl Ord for Key {
    /// Newest first, then by id, so the order is total.
    fn cmp(&self, other: &Self) -> Ordering {
        (&other.updated_at, &other.id).cmp(&(&self.updated_at, &self.id))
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

/// The cursor of a page that ends at `key`.
pub(crate) fn encode(key: &Key) -> String {
    let written = Written {
        u: key.updated_at.clone(),
        i: key.id.as_str().to_owned(),
    };
    encode_url(&serde_json::to_vec(&written).unwrap_or_default())
}

/// The place a cursor this daemon gave names.
///
/// # Errors
/// `-32602` (Invalid params) for any other text.
pub(crate) fn decode(text: &str) -> Result<Key, Error> {
    decode_url(text)
        .ok()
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
    fn a_cursor_is_the_base64url_of_its_moment_and_id_and_any_other_text_is_refused() {
        let key = Key::new("x".to_owned(), SessionId::new("y".to_owned()));
        assert_eq!(encode(&key), "eyJ1IjoieCIsImkiOiJ5In0");
        assert_eq!(decode("eyJ1IjoieCIsImkiOiJ5In0").ok(), Some(key));
        for other in [
            "",
            "Y",
            "YWI",
            "eyJ1IjoieCIsImkiOiJ5In0=",
            "eyJ1IjoieCIsImkiOiJ5In1",
            "é",
        ] {
            let refused = decode(other).unwrap_err();
            assert_eq!(i32::from(refused.code), -32602, "{other}");
            assert_eq!(
                refused.data,
                Some(
                    serde_json::json!({ "cursor": other, "reason": "not a cursor this daemon gave" })
                )
            );
        }
    }

    #[test]
    fn a_cursor_decodes_to_what_it_encoded() {
        let key = Key::new(
            "2026-11-28T10:00:00.000Z".to_owned(),
            SessionId::new("s-1".to_owned()),
        );
        assert_eq!(decode(&encode(&key)).ok(), Some(key));
    }
}
