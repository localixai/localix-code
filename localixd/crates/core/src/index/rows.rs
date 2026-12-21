//! Every session of every harness the daemon has read or made, by our id: what `session/list`
//! answers from with no harness asked. Derived from the harnesses' own lists and the daemon's own
//! lifecycle, held in memory only and erasable (D5): the agent's files stay the truth. Kept in list
//! order as it changes, so a page is a walk from its cursor, never a sort.

use std::collections::{BTreeMap, BTreeSet};
use std::ops::Bound;

use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::meta::SessionOrigin;

use super::listing::Key;

/// One session as the index holds it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Row {
    /// Our id (the store's), the list's key.
    pub(crate) id: SessionId,
    /// Its harness.
    pub(crate) harness: HarnessId,
    /// The harness's id for it; none for a session the daemon made until a list names it.
    pub(crate) harness_session: Option<String>,
    /// Its folder.
    pub(crate) cwd: String,
    /// The harness's title for it.
    pub(crate) title: Option<String>,
    /// The person's (`_ai.localix/session/rename`), kept by the store, over the harness's.
    pub(crate) person_title: Option<String>,
    /// ISO 8601: when its last message came, the time the list shows.
    pub(crate) updated_at: String,
    /// ISO 8601: when the person last wrote in it, else when it was made: the list's order, so a
    /// row moves only when the person writes, never on an answer, a turn's end or a title
    /// (LXD-051).
    pub(crate) order_at: String,
    /// ISO 8601: when it was made; none for one made before the store kept it.
    pub(crate) created_at: Option<String>,
    /// The list's `seq` when the row was added: a whole read keeps rows added after it began.
    pub(crate) added: u64,
    /// Where it came from, as the store keeps it (`ai.localix/origin`).
    pub(crate) origin: SessionOrigin,
}

impl Row {
    pub(crate) fn key(&self) -> Key {
        Key::new(self.order_at.clone(), self.id.clone())
    }

    /// A session the store keeps (`Boot::listed`), as the list holds it: ordered by when the
    /// person last wrote, else when it was made; shown at its last message. A moment the store
    /// does not know reads as the epoch, last in the list.
    pub(crate) fn of_record(record: &localixd_contracts::store::SessionRecord) -> Self {
        let iso = |at: Option<u64>| {
            at.and_then(localixd_contracts::time::Timestamp::from_unix_millis)
                .map(String::from)
        };
        let listed = &record.listed;
        let created_at = iso(listed.created_at);
        let order_at = iso(listed.prompted_at)
            .or_else(|| created_at.clone())
            .unwrap_or_else(|| EPOCH.to_owned());
        let updated_at = iso(listed.message_at).unwrap_or_else(|| order_at.clone());
        Self {
            id: record.id.clone(),
            harness: record.harness.clone(),
            harness_session: Some(record.harness_session.clone()),
            cwd: record.cwd.clone(),
            title: listed.auto_title.clone(),
            person_title: record.title.clone(),
            updated_at,
            order_at,
            created_at,
            added: 0,
            origin: record.origin,
        }
    }
}

/// The first moment, for a session whose moments the store does not know.
const EPOCH: &str = "1970-01-01T00:00:00.000Z";

/// The rows, by id and in list order.
#[derive(Debug, Default, Clone)]
pub(crate) struct Rows {
    by_id: BTreeMap<SessionId, Row>,
    order: BTreeSet<Key>,
}

impl Rows {
    pub(crate) fn get(&self, id: &SessionId) -> Option<&Row> {
        self.by_id.get(id)
    }

    pub(crate) fn len(&self) -> usize {
        self.by_id.len()
    }

    /// Adds the row, or replaces the one of its id.
    pub(crate) fn put(&mut self, row: Row) {
        self.remove(&row.id);
        self.order.insert(row.key());
        self.by_id.insert(row.id.clone(), row);
    }

    /// Changes a row in place, its place in the list kept true.
    pub(crate) fn update(&mut self, id: &SessionId, change: impl FnOnce(&mut Row)) {
        if let Some(mut row) = self.remove(id) {
            change(&mut row);
            self.put(row);
        }
    }

    pub(crate) fn remove(&mut self, id: &SessionId) -> Option<Row> {
        let row = self.by_id.remove(id)?;
        self.order.remove(&row.key());
        Some(row)
    }

    /// Every row after `after` (from the newest when none), newest first.
    pub(crate) fn after<'rows>(
        &'rows self,
        after: Option<&Key>,
    ) -> impl Iterator<Item = (&'rows Key, &'rows Row)> + 'rows {
        let from = after.map_or(Bound::Unbounded, |key| Bound::Excluded(key.clone()));
        self.order
            .range((from, Bound::Unbounded))
            .filter_map(|key| self.by_id.get(&key.id).map(|row| (key, row)))
    }
}
