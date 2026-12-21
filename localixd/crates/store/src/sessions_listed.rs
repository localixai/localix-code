//! What the list shows of the sessions the daemon made (D5, LXD-051): every one its harness keeps
//! and the person wrote in, read once as the daemon starts, and each thing learned of one kept as
//! it comes. A session an agent had of its own (`found`), one kept before the store said (null),
//! or one made and never written in, is never listed.

use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::meta::SessionOrigin;
use localixd_contracts::store::{AUTO_TITLE_CHARS, Listed, Mark, SessionRecord};
use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::{Error, SqliteStore};

/// The most sessions the list reads at a start (S6).
const LISTED_MOST: i64 = 20_000;

// A session listed is one the person wrote in: a prompt kept (step 13), or a title, theirs or the
// one its first prompt or harness gave. A made one never written in (an agent that refused its
// first turn before step 13, a chat opened and left) has nothing to show and is not listed.
const LISTED: &str = "select id, harness, harness_session, cwd, title, auto_title, created_at, \
     prompted_at, message_at from sessions where origin = 'made' and kept = 1 \
     and (prompted_at is not null or auto_title is not null or title is not null) limit ?1";
const LISTED_OF: &str =
    "select auto_title, created_at, prompted_at, message_at from sessions where id = ?1";
const MADE: &str = "update sessions set created_at = ?1 where id = ?2 and created_at is null";
const TITLED: &str = "update sessions set auto_title = ?1 where id = ?2";
const PROMPTED: &str = "update sessions set prompted_at = max(coalesce(prompted_at, 0), ?1), \
     message_at = max(coalesce(message_at, 0), ?1) where id = ?2";
const MESSAGED: &str =
    "update sessions set message_at = max(coalesce(message_at, 0), ?1) where id = ?2";

impl SqliteStore {
    /// Every session the daemon made that its harness keeps. A row whose harness is not a
    /// harness id (a file damaged by hand) is left out (S4).
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the read.
    pub fn listed(&self) -> Result<Vec<SessionRecord>, Error> {
        let mut statement = self
            .conn
            .prepare_cached(LISTED)
            .map_err(Error::sqlite("read the list"))?;
        let rows = statement
            .query_map([LISTED_MOST], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    listed_at(row, 5)?,
                ))
            })
            .map_err(Error::sqlite("read the list"))?;
        let mut listed = Vec::new();
        for row in rows {
            let (id, harness, harness_session, cwd, title, shown) =
                row.map_err(Error::sqlite("read the list"))?;
            let Ok(harness) = HarnessId::try_from(harness) else {
                continue;
            };
            listed.push(SessionRecord {
                id: SessionId::new(id),
                harness,
                harness_session,
                cwd,
                title,
                kept: true,
                origin: SessionOrigin::Made,
                listed: shown,
            });
        }
        Ok(listed)
    }

    /// Keeps one thing learned of a session the daemon made. An id not known is left alone; a
    /// creation kept already is not moved, and a moment never goes back.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the write.
    pub fn mark(&mut self, id: &SessionId, mark: &Mark) -> Result<(), Error> {
        let id = id.as_str();
        let (sql, op, value): (&'static str, &'static str, rusqlite::types::Value) = match mark {
            Mark::Made(at) => (MADE, "keep when a session was made", millis(*at).into()),
            Mark::Titled(title) => (TITLED, "title a session", one_line(title).into()),
            Mark::Prompted(at) => (PROMPTED, "keep when the person wrote", millis(*at).into()),
            Mark::Messaged(at) => (MESSAGED, "keep when a message came", millis(*at).into()),
        };
        self.conn
            .prepare_cached(sql)
            .and_then(|mut statement| statement.execute(params![value, id]))
            .map(|_rows| ())
            .map_err(Error::sqlite(op))
    }

    /// What the list shows of one of our ids; nothing known for an id not known.
    pub(crate) fn listed_of(conn: &Connection, id: &str) -> Result<Listed, Error> {
        conn.prepare_cached(LISTED_OF)
            .and_then(|mut statement| {
                statement
                    .query_row([id], |row| listed_at(row, 0))
                    .optional()
            })
            .map(Option::unwrap_or_default)
            .map_err(Error::sqlite("read a session's list fields"))
    }
}

/// The four list fields from `start` on; a moment that is not one (negative, damaged by hand)
/// reads as unknown (S4).
fn listed_at(row: &Row<'_>, start: usize) -> rusqlite::Result<Listed> {
    let moment = |at: usize| -> rusqlite::Result<Option<u64>> {
        Ok(row
            .get::<_, Option<i64>>(at)?
            .and_then(|v| u64::try_from(v).ok()))
    };
    Ok(Listed {
        auto_title: row.get(start)?,
        created_at: moment(start + 1)?,
        prompted_at: moment(start + 2)?,
        message_at: moment(start + 3)?,
    })
}

/// A moment as SQLite keeps it; one past what it holds stays at its greatest.
fn millis(at: u64) -> i64 {
    i64::try_from(at).unwrap_or(i64::MAX)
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
    use localixd_contracts::store::Mark;

    use crate::SqliteStore;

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
