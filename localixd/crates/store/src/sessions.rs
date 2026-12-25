//! The `sessions` table: which harness session each of our ids stands for, whether the harness
//! keeps it yet, and the title the person gave it. Every statement is prepared once and cached on the connection; every write is
//! one transaction.

use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::meta::SessionOrigin;
use localixd_contracts::store::SessionRecord;
use rusqlite::{
    Connection, ErrorCode, OptionalExtension, Transaction, TransactionBehavior, params,
};

use crate::sessions_listed::listed_at;
use crate::sql::exec;
use crate::{Error, SqliteStore, id};

const BY_PAIR: &str = "select id from sessions where harness = ?1 and harness_session = ?2";
const BY_ID: &str = "select harness, harness_session, cwd, title, kept, origin, auto_title, \
     created_at, prompted_at, message_at from sessions where id = ?1";
const INSERT: &str = "insert into sessions (id, harness, harness_session, cwd, kept, origin) \
     values (?1, ?2, ?3, ?4, 0, 'made')";
const RANDOM: &str = "select randomblob(16)";
const REBIND: &str =
    "update sessions set harness = ?1, harness_session = ?2, kept = 0 where id = ?3";
const KEEP: &str = "update sessions set kept = 1 where id = ?1";
const RENAME: &str = "update sessions set title = ?1 where id = ?2";
const REMOVE: &str = "delete from sessions where id = ?1";

impl SqliteStore {
    /// Our id for a harness session a client made through the daemon (`session/new`), made on
    /// first sight (not kept by its harness yet, origin `made`) and stable after. One kept before
    /// keeps the origin it had (LXD-051).
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the read or the write.
    pub fn id_for(
        &mut self,
        harness: &HarnessId,
        harness_session: &str,
        cwd: &str,
    ) -> Result<SessionId, Error> {
        // The common case, a session seen before, is one cached read and no write lock.
        if let Some(id) = pair(&self.conn, harness, harness_session)? {
            return Ok(id);
        }
        let tx = begin(&mut self.conn)?;
        let id = found_or_made(&tx, harness, harness_session, cwd)?;
        tx.commit().map_err(Error::sqlite("commit an id"))?;
        Ok(id)
    }

    /// The record of one of our ids. A row whose harness is not a harness id (a file damaged by
    /// hand) reads as nothing known (S4).
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the read.
    pub fn get(&self, id: &SessionId) -> Result<Option<SessionRecord>, Error> {
        self.conn
            .prepare_cached(BY_ID)
            .and_then(|mut by_id| {
                by_id
                    .query_row([id.as_str()], |row| {
                        let Ok(harness) = HarnessId::try_from(row.get::<_, String>(0)?) else {
                            return Ok(None);
                        };
                        Ok(Some(SessionRecord {
                            id: id.clone(),
                            harness,
                            harness_session: row.get(1)?,
                            cwd: row.get(2)?,
                            title: row.get(3)?,
                            kept: row.get(4)?,
                            origin: origin_of(row.get::<_, Option<String>>(5)?.as_deref()),
                            listed: listed_at(row, 6)?,
                        }))
                    })
                    .optional()
            })
            .map(Option::flatten)
            .map_err(Error::sqlite("read a session"))
    }

    /// Points our id at another harness session, not kept by its harness yet (a move before the
    /// first prompt, or a session with no turn made anew). An id not known is left alone.
    ///
    /// # Errors
    /// [`Error::Taken`] when another of our ids stands for that harness session;
    /// [`Error::Sqlite`] when SQLite refuses the write.
    pub fn rebind(
        &mut self,
        id: &SessionId,
        harness: &HarnessId,
        harness_session: &str,
    ) -> Result<(), Error> {
        let changed = self.conn.prepare_cached(REBIND).and_then(|mut rebind| {
            rebind.execute(params![harness.as_str(), harness_session, id.as_str()])
        });
        match changed {
            Ok(_rows) => Ok(()),
            Err(source) if source.sqlite_error_code() == Some(ErrorCode::ConstraintViolation) => {
                Err(Error::Taken)
            }
            Err(source) => Err(Error::Sqlite {
                op: "rebind a session",
                source,
            }),
        }
    }

    /// Marks one of our ids as kept by its harness (its first turn). An id not known is left
    /// alone.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the write.
    pub fn keep(&mut self, id: &SessionId) -> Result<(), Error> {
        exec(&self.conn, KEEP, [id.as_str()], "keep a session")
    }

    /// Forgets one of our ids; its harness session gets a new id if it is seen again.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the write.
    pub fn remove(&mut self, id: &SessionId) -> Result<(), Error> {
        let waits = self.waits(id.as_str())?;
        exec(&self.conn, REMOVE, [id.as_str()], "remove a session")?;
        // Its queue went with it, and so do the words in it.
        if waits {
            self.empty_log();
        }
        Ok(())
    }

    /// Keeps the title the person gave a session, over any the harness gives.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the write.
    pub fn rename(&mut self, id: &SessionId, title: &str) -> Result<(), Error> {
        let row = params![title, id.as_str()];
        exec(&self.conn, RENAME, row, "rename a session")
    }
}

/// A stored origin: `made`, `found`, or anything else (null before step 12, a value damaged by
/// hand) unknown (S4).
fn origin_of(stored: Option<&str>) -> SessionOrigin {
    match stored {
        Some("made") => SessionOrigin::Made,
        Some("found") => SessionOrigin::Found,
        _ => SessionOrigin::Unknown,
    }
}

/// The id that stands for a harness session, if one does.
fn pair(
    conn: &Connection,
    harness: &HarnessId,
    harness_session: &str,
) -> Result<Option<SessionId>, Error> {
    conn.prepare_cached(BY_PAIR)
        .and_then(|mut by_pair| {
            by_pair
                .query_row([harness.as_str(), harness_session], |row| row.get(0))
                .optional()
        })
        .map(|id| id.map(SessionId::new))
        .map_err(Error::sqlite("find a session"))
}

/// The write lock taken up front (`begin immediate`), so the reads made under it stay true until
/// the commit, whatever another connection does.
fn begin(conn: &mut Connection) -> Result<Transaction<'_>, Error> {
    conn.transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(Error::sqlite("begin making an id"))
}

/// Our id for a harness session under the write lock: the one stored, read again as another
/// connection may have made it since, or a new one drawn and inserted, made through the daemon and
/// not kept by its harness yet.
fn found_or_made(
    tx: &Transaction<'_>,
    harness: &HarnessId,
    harness_session: &str,
    cwd: &str,
) -> Result<SessionId, Error> {
    // A session kept before keeps where it came from: one an agent had of its own, or one kept
    // before the store said, is never made the daemon's by a later sight (LXD-051).
    if let Some(id) = pair(tx, harness, harness_session)? {
        return Ok(id);
    }
    let random: [u8; 16] = tx
        .prepare_cached(RANDOM)
        .and_then(|mut random| random.query_row([], |row| row.get(0)))
        .map_err(Error::sqlite("draw an id"))?;
    let id = id::uuid_v4(random);
    let row = params![id, harness.as_str(), harness_session, cwd];
    exec(tx, INSERT, row, "keep an id")?;
    Ok(SessionId::new(id))
}
