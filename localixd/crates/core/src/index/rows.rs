//! Every session the list holds, by our id: what `session/list` answers from. Seeded from the
//! store and changed as the daemon's own sessions change, held in memory only (D5). Kept in list
//! order as it changes, so a page is a walk from its cursor, never a sort.

use std::collections::{BTreeMap, BTreeSet};
use std::ops::Bound;

use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::meta::SessionOrigin;
use localixd_contracts::time::Timestamp;

use super::listing::Key;

/// One session as the index holds it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Row {
    /// Our id (the store's), the list's key.
    pub(crate) id: SessionId,
    /// Its harness.
    pub(crate) harness: HarnessId,
    /// Its folder.
    pub(crate) cwd: String,
    /// The harness's title for it.
    pub(crate) title: Option<String>,
    /// The person's (`_ai.localix/session/rename`), kept by the store, over the harness's.
    pub(crate) person_title: Option<String>,
    /// When its last message came, the time the list shows.
    pub(crate) updated_at: Timestamp,
    /// When the person last wrote in it, else when it was made: the list's order, so a
    /// row moves only when the person writes, never on an answer, a turn's end or a title
    /// (LXD-051).
    pub(crate) order_at: Timestamp,
    /// When it was made; none for one made before the store kept it.
    pub(crate) created_at: Option<Timestamp>,
    /// Where it came from, as the store keeps it (`ai.localix/origin`).
    pub(crate) origin: SessionOrigin,
}

impl Row {
    pub(crate) fn key(&self) -> Key {
        Key::new(self.order_at.clone().into(), self.id.clone())
    }

    /// A session the store keeps (`Boot::listed`), as the list holds it: ordered by when the
    /// person last wrote, else when it was made; shown at its last message. A moment the store
    /// does not know reads as the epoch, last in the list.
    pub(crate) fn of_record(record: &localixd_contracts::store::SessionRecord) -> Self {
        let listed = &record.listed;
        let moment = |at: Option<u64>| at.and_then(Timestamp::from_unix_millis);
        let created_at = moment(listed.created_at);
        let order_at = moment(listed.prompted_at)
            .or_else(|| created_at.clone())
            .unwrap_or_else(|| Timestamp::capped(0));
        let updated_at = moment(listed.message_at).unwrap_or_else(|| order_at.clone());
        Self {
            id: record.id.clone(),
            harness: record.harness.clone(),
            cwd: record.cwd.clone(),
            title: listed.auto_title.clone(),
            person_title: record.title.clone(),
            updated_at,
            order_at,
            created_at,
            origin: record.origin,
        }
    }
}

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
