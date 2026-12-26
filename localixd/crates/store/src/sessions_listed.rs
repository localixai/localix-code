//! What the list shows of the sessions the daemon made (D5, LXD-051): every one its harness keeps
//! and the person wrote in, and one whose prompt still waits in its queue, read once as the daemon
//! starts, and each thing learned of one kept as it comes. A session an agent had of its own
//! (`found`), one kept before the store said (null), or one made and never written in, is never
//! listed. Nor is an application's own (LXD-062): a question (`system`, step 15), which a daemon that
//! ended before it was forgotten leaves to be deleted in its harness, or a dialog (`aside`, step 16).

use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::meta::SessionOrigin;
use localixd_contracts::store::{AUTO_TITLE_CHARS, Listed, Mark, SessionRecord};
use rusqlite::{Row, params};

use crate::sql::{exec, rows, stored, whole};
use crate::{Error, SqliteStore};

/// The most sessions the list reads at a start (S6): the first of them as the list orders them.
const LISTED_MOST: i64 = 20_000;

// A session listed is one the person wrote in: a prompt kept (step 13), or a title, theirs or the
// one its first prompt or harness gave. A made one never written in (an agent that refused its
// first turn before step 13, a chat opened and left) has nothing to show and is not listed. One
// whose first prompt waits in its queue (step 14) is kept by no harness yet, and is listed: the
// prompt goes by the person's word, which they give in the chat.
const LISTED: &str = "select id, harness, harness_session, cwd, title, auto_title, created_at, \
     prompted_at, message_at, kept from sessions where origin = 'made' and system = 0 and aside = 0 \
     and ((kept = 1 and (prompted_at is not null or auto_title is not null or title is not null)) \
     or id in (select session from queue)) \
     order by coalesce(prompted_at, created_at) desc limit ?1";
const MADE: &str = "update sessions set created_at = ?1 where id = ?2 and created_at is null";
const TITLED: &str = "update sessions set auto_title = ?1 where id = ?2";
const PROMPTED: &str = "update sessions set prompted_at = max(coalesce(prompted_at, 0), ?1), \
     message_at = max(coalesce(message_at, 0), ?1) where id = ?2";
const SYSTEM: &str = "update sessions set system = 1 where id = ?1";
const ASIDE: &str = "update sessions set aside = 1 where id = ?1";
const ASIDES: &str = "select id from sessions where aside = 1 limit ?1";
const LEFTOVER: &str = "select id, harness, harness_session, cwd, kept from sessions \
     where system = 1 limit ?1";
const MESSAGED: &str =
    "update sessions set message_at = max(coalesce(message_at, 0), ?1) where id = ?2";

impl SqliteStore {
    /// Every session the daemon made that its harness keeps, or that has a prompt waiting. A row
    /// whose harness is not a harness id (a file damaged by hand) is left out (S4).
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the read.
    pub fn listed(&self) -> Result<Vec<SessionRecord>, Error> {
        rows(&self.conn, LISTED, [LISTED_MOST], "read the list", |row| {
            let Ok(harness) = HarnessId::try_from(row.get::<_, String>(1)?) else {
                return Ok(None);
            };
            Ok(Some(SessionRecord {
                id: SessionId::new(row.get::<_, String>(0)?),
                harness,
                harness_session: row.get(2)?,
                cwd: row.get(3)?,
                title: row.get(4)?,
                kept: row.get(9)?,
                origin: SessionOrigin::Made,
                listed: listed_at(row, 5)?,
            }))
        })
    }

    /// The system sessions not forgotten yet. A row whose harness is not a harness id is left out.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the read.
    pub fn leftover(&self) -> Result<Vec<SessionRecord>, Error> {
        let op = "read the system sessions";
        rows(&self.conn, LEFTOVER, [LISTED_MOST], op, |row| {
            let Ok(harness) = HarnessId::try_from(row.get::<_, String>(1)?) else {
                return Ok(None);
            };
            Ok(Some(SessionRecord {
                id: SessionId::new(row.get::<_, String>(0)?),
                harness,
                harness_session: row.get(2)?,
                cwd: row.get(3)?,
                title: None,
                kept: row.get(4)?,
                origin: SessionOrigin::Made,
                listed: Listed::default(),
            }))
        })
    }

    /// The applications' own dialogs, by id: all of them, as the core makes no more than
    /// [`ASIDES_MOST`](localixd_contracts::store::ASIDES_MOST), far under what is read. One left out
    /// would be taken for a chat.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the read.
    pub fn asides(&self) -> Result<Vec<SessionId>, Error> {
        rows(
            &self.conn,
            ASIDES,
            [LISTED_MOST],
            "read the dialogs",
            |row| Ok(Some(SessionId::new(row.get::<_, String>(0)?))),
        )
    }

    /// Keeps one thing learned of a session the daemon made. An id not known is left alone; a
    /// creation kept already is not moved, and a moment never goes back.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the write.
    pub fn mark(&mut self, id: &SessionId, mark: &Mark) -> Result<(), Error> {
        let id = id.as_str();
        let (sql, op, value): (&'static str, &'static str, rusqlite::types::Value) = match mark {
            Mark::Made(at) => (MADE, "keep when a session was made", stored(*at).into()),
            Mark::Titled(title) => (TITLED, "title a session", one_line(title).into()),
            Mark::Prompted(at) => (PROMPTED, "keep when the person wrote", stored(*at).into()),
            Mark::Messaged(at) => (MESSAGED, "keep when a message came", stored(*at).into()),
            Mark::System => return exec(&self.conn, SYSTEM, [id], "keep a system session apart"),
            Mark::Aside => return exec(&self.conn, ASIDE, [id], "keep a dialog apart"),
        };
        exec(&self.conn, sql, params![value, id], op)
    }
}

/// The four list fields from `start` on; a moment that is not one (negative, damaged by hand)
/// reads as unknown (S4).
pub(crate) fn listed_at(row: &Row<'_>, start: usize) -> rusqlite::Result<Listed> {
    let moment = |at: usize| -> rusqlite::Result<Option<u64>> {
        Ok(row.get::<_, Option<i64>>(at)?.and_then(whole))
    };
    Ok(Listed {
        auto_title: row.get(start)?,
        created_at: moment(start + 1)?,
        prompted_at: moment(start + 2)?,
        message_at: moment(start + 3)?,
    })
}

/// A title as one line of at most [`AUTO_TITLE_CHARS`] characters.
pub(crate) fn one_line(title: &str) -> String {
    let line = title
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("");
    line.chars().take(AUTO_TITLE_CHARS).collect()
}

#[cfg(test)]
mod tests {
    use localixd_contracts::ids::HarnessId;
    use localixd_contracts::store::{ASIDES_MOST, Mark};

    use crate::SqliteStore;

    /// An application's own is never the person's, whatever is learned of it, and is told of
    /// apart until it is forgotten.
    #[test]
    fn a_system_session_is_left_over_and_never_listed() {
        let mut store = SqliteStore::open_in_memory().unwrap();
        let harness = HarnessId::try_from("codex".to_owned()).unwrap();
        let id = store.id_for(&harness, "theirs", "/p").unwrap();
        store.mark(&id, &Mark::System).unwrap();
        store.keep(&id).unwrap();
        store.mark(&id, &Mark::Prompted(2)).unwrap();
        assert_eq!(store.listed().unwrap(), []);
        let left = store.leftover().unwrap();
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].harness_session, "theirs");
        store.remove(&id).unwrap();
        assert_eq!(store.leftover().unwrap(), []);
    }

    /// Every dialog there may be is told of at a start: one left out would be listed, and any device
    /// could open it.
    #[test]
    fn every_aside_there_may_be_is_read_and_none_is_listed() {
        let mut store = SqliteStore::open_in_memory().unwrap();
        let harness = HarnessId::try_from("codex".to_owned()).unwrap();
        for number in 0..=ASIDES_MOST {
            let id = store.id_for(&harness, &number.to_string(), "/p").unwrap();
            store.mark(&id, &Mark::Aside).unwrap();
            store.keep(&id).unwrap();
            store.mark(&id, &Mark::Prompted(2)).unwrap();
        }
        assert_eq!(store.asides().unwrap().len(), ASIDES_MOST + 1);
        assert_eq!(store.listed().unwrap(), []);
    }

    /// A session made and kept is listed only once the person wrote in it or it has a title: an
    /// agent that refused its first turn, or a chat opened and left, leaves nothing to list.
    #[test]
    fn a_session_never_written_in_is_not_listed() {
        let mut store = SqliteStore::open_in_memory().unwrap();
        let harness = HarnessId::try_from("codex".to_owned()).unwrap();
        let mut made = |name: &str| {
            let id = store.id_for(&harness, name, "/p").unwrap();
            store.keep(&id).unwrap();
            store.mark(&id, &Mark::Made(1)).unwrap();
            id
        };
        let (empty, written, titled) = (made("empty"), made("written"), made("titled"));
        store.mark(&written, &Mark::Prompted(2)).unwrap();
        store
            .mark(&titled, &Mark::Titled("Fix it".to_owned()))
            .unwrap();
        let mut listed: Vec<_> = store.listed().unwrap().into_iter().map(|r| r.id).collect();
        listed.sort_by(|a, b| a.as_str().cmp(b.as_str()));
        let mut want = vec![written, titled];
        want.sort_by(|a, b| a.as_str().cmp(b.as_str()));
        assert_eq!(listed, want);
        assert!(!store.listed().unwrap().iter().any(|r| r.id == empty));
    }
}
