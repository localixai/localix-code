//! One page's entries into the index: a session met for the first time is added and told `created`;
//! one held, listed again with what a list shows of it moved, is told `updated`; and a list read to
//! its end drops what it no longer holds. A read for names touches only the sessions those names
//! are of.

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::ext::sessions::SessionOp;
use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::store::SessionRecord;
use serde::Deserialize;

use super::moment;
use super::reads::{Read, Want};
use super::rows::{Row, Rows, mark_of};
use super::{Index, Waiting};
use crate::io::{ReadCall, SessionTimesAsk};
use crate::{World, machine};

/// One entry of a harness's `session/list` page.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Info {
    pub(crate) session_id: String,
    pub(crate) cwd: String,
    #[serde(default)]
    pub(crate) title: Option<String>,
    #[serde(default)]
    pub(crate) updated_at: Option<String>,
}

impl Index {
    /// Store records arrived: read tail activity timestamps when the harness declares an activity
    /// timestamp path and a sessions folder, otherwise visit the page directly.
    pub(crate) fn records_ready(
        &mut self,
        world: &mut World,
        harness: &HarnessId,
        records: Vec<SessionRecord>,
    ) {
        let field = self
            .marks
            .get(harness)
            .and_then(|marks| marks.activity.clone());
        let root = world
            .pool()
            .entry(harness)
            .and_then(|entry| entry.sessions_dir.clone());
        if let (Some(field), Some(root)) = (field, root)
            && let Some(read) = self.reads.get_mut(harness).and_then(|r| r.read.as_mut())
        {
            let sessions = sessions_to_time(&self.rows, harness, read);
            if !sessions.is_empty() {
                read.records = records;
                let ask = SessionTimesAsk {
                    root,
                    field,
                    sessions,
                };
                let waiting = machine::Waiting::Index(Waiting::Times(harness.clone()));
                world.read(ReadCall::SessionTimes(ask), waiting);
                return;
            }
        }
        self.visit_page(world, harness, records, &BTreeMap::new());
    }

    /// Tail activity timestamps arrived: visit the page with them applied.
    pub(crate) fn times_ready(
        &mut self,
        world: &mut World,
        harness: &HarnessId,
        times: &BTreeMap<String, String>,
    ) {
        let records = self
            .reads
            .get_mut(harness)
            .and_then(|r| r.read.as_mut())
            .map_or_default(|read| std::mem::take(&mut read.records));
        self.visit_page(world, harness, records, times);
    }

    /// One entry of a harness's list into the index; whether it told anything.
    pub(crate) fn visit(
        &mut self,
        world: &mut World,
        harness: &HarnessId,
        info: Info,
        record: Option<SessionRecord>,
        activity: Option<&str>,
        how: Visit,
    ) -> bool {
        let tombstoned = self
            .reads
            .get(harness)
            .is_some_and(|reading| reading.tombstones.contains(&info.session_id));
        let known = self.rows.find(harness, &info.session_id).cloned();
        let Some(id) = known.or_else(|| record.as_ref().map(|record| record.id.clone())) else {
            return false;
        };
        if tombstoned || self.own_now(world.now(), &id) {
            return false;
        }
        let effective = activity
            .or(info.updated_at.as_deref())
            .filter(|raw| !raw.is_empty())
            .map(moment::normalize);
        if self.rows.get(&id).is_some() {
            return self.moved(world, &id, &info, effective.as_deref(), how);
        }
        // A session with no timestamp sorts after dated ones rather than jumping to the top.
        let updated_at = effective.clone().unwrap_or_default();
        // A session made here and held apart until its first turn stays made, whatever the
        // store's answer to this read said when the read raced its making.
        let origin = self.unturned.get(&id).map(|held| held.origin);
        let origin = origin.or_else(|| record.as_ref().map(|record| record.origin));
        let row = Row {
            id: id.clone(),
            harness: harness.clone(),
            heard: Some(mark_of(info.title.as_deref(), effective.as_deref())),
            harness_session: Some(info.session_id),
            cwd: info.cwd,
            title: info.title,
            person_title: record.and_then(|record| record.title),
            updated_at,
            added: self.changes(world).seq().saturating_add(1),
            origin: origin.unwrap_or(localixd_contracts::meta::SessionOrigin::Unknown),
        };
        self.rows.put(row);
        // A made session the harness lists is kept by it: listed now, not at its first turn.
        self.unturned.remove(&id);
        self.told(
            world,
            &id,
            SessionOp::Created,
            how.named || (how.names && how.built),
        );
        true
    }

    /// A row the index holds, listed again: told when what a list shows of it moved.
    fn moved(
        &mut self,
        world: &mut World,
        id: &SessionId,
        info: &Info,
        effective: Option<&str>,
        how: Visit,
    ) -> bool {
        // A read for names leaves every session it was not told of as it is.
        if how.names && !how.named {
            return false;
        }
        let mark = mark_of(info.title.as_deref(), effective);
        let before = self.rows.get(id).and_then(|row| row.heard.clone());
        let tells = before.as_ref() != Some(&mark) && (before.is_some() || how.named);
        self.rows.update(id, |row| {
            row.heard = Some(mark);
            row.harness_session = Some(info.session_id.clone());
            if tells {
                row.title = info.title.clone().or_else(|| row.title.take());
                if let Some(updated_at) = effective {
                    updated_at.clone_into(&mut row.updated_at);
                }
            }
        });
        if tells {
            self.told(world, id, SessionOp::Updated, how.named);
        }
        tells
    }

    /// The list was read to its end: what it no longer holds is gone. A whole read drops every
    /// row of the harness it did not list; a read for names, the rows those names were of. A live
    /// session, and a row added since the read began, stay: the daemon knows them better.
    pub(crate) fn unlisted(&mut self, world: &mut World, harness: &HarnessId, read: &Read) {
        let names = match &read.want {
            Want::Newest => return,
            Want::All => None,
            Want::Names(names) => Some(names),
        };
        for id in self.rows.in_harness(harness) {
            let Some(row) = self.rows.get(&id) else {
                continue;
            };
            let session = row.harness_session.as_deref();
            if session.is_some_and(|session| read.seen.contains(session))
                || row.added > read.start
                || self.live.contains(&id)
            {
                continue;
            }
            if let Some(names) = names
                && !session.is_some_and(|session| names.iter().any(|name| name.contains(session)))
            {
                continue;
            }
            self.drop_row(world, &id);
        }
    }
}

/// How one entry is read: named by an outside write, in a read for names, its harness read
/// whole once before.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Visit {
    pub(crate) named: bool,
    pub(crate) names: bool,
    pub(crate) built: bool,
}

/// Takes from `names` every name of this session's files; whether there was one.
pub(crate) fn found(names: &mut BTreeSet<String>, harness_session: &str) -> bool {
    let before = names.len();
    names.retain(|name| !name.contains(harness_session));
    names.len() != before
}

/// Which sessions on `read.page` need their file's tail timestamp checked: for a watch read
/// (`Want::Names`), only the named or unseen ones; for a full or newest read, every session on
/// the page.
fn sessions_to_time(rows: &Rows, harness: &HarnessId, read: &Read) -> Vec<String> {
    read.page
        .iter()
        .filter(|info| {
            let Some(names) = &read.names else {
                return true;
            };
            rows.find(harness, &info.session_id).is_none()
                || names.iter().any(|name| name.contains(&info.session_id))
        })
        .map(|info| info.session_id.clone())
        .collect()
}
