//! The `queue` and `queue_spent` tables (`_ai.localix/queue/*`, step 14): the prompts that wait in
//! each session's queue, and for a day the keys of those that left. Read whole at boot; a row the
//! port's types refuse (the file's owner damaged it) reads as nothing, never as an error (S4). One
//! change is one transaction: a prompt that takes another's place never stands beside it, and a
//! prompt gone leaves its key, and its words in neither the file nor its write-ahead log.

use localixd_contracts::ext::queue::PromptKey;
use localixd_contracts::ids::{DeviceId, SessionId};
use localixd_contracts::store::{QueueKept, QueueRow, QueueWrite, SpentKey};
use rusqlite::{Row, TransactionBehavior, params};
use serde_json::Value;

use crate::sql::{exec, rows, stored};
use crate::{Error, SqliteStore};

const PROMPTS: &str =
    "select session, key, place, device, at, prompt, going from queue order by session, place";
const SPENT: &str =
    "select session, key, sent, kept_until from queue_spent order by kept_until, session, key";
const DROP: &str = "delete from queue where session = ?1 and key = ?2";
const SPEND: &str = "insert or replace into queue_spent (session, key, sent, kept_until) values \
                     (?1, ?2, ?3, ?4)";
const PUT: &str = "insert into queue (session, key, place, device, at, prompt, going) values \
                   (?1, ?2, ?3, ?4, ?5, ?6, ?7)";
const MOVE: &str = "update queue set place = ?3, going = ?4 where session = ?1 and key = ?2";
const FORGET: &str = "delete from queue_spent where kept_until < ?1";

const WAITS: &str = "select exists (select 1 from queue where session = ?1)";

/// What a read of the queues is called in its errors.
const READ: &str = "read the queues";

fn prompt(row: &Row<'_>) -> rusqlite::Result<Option<QueueRow>> {
    let (session, key, device): (String, String, String) = (row.get(0)?, row.get(1)?, row.get(3)?);
    let blocks: String = row.get(5)?;
    let at: i64 = row.get(4)?;
    let read = || {
        Some(QueueRow {
            session: SessionId::new(session),
            key: PromptKey::try_from(key).ok()?,
            place: row.get(2).ok()?,
            device: DeviceId::try_from(device).ok()?,
            at: u64::try_from(at).ok()?,
            prompt: serde_json::from_str(&blocks).ok().filter(Value::is_array)?,
            going: row.get(6).ok()?,
        })
    };
    Ok(read())
}

fn spent(row: &Row<'_>) -> rusqlite::Result<Option<SpentKey>> {
    let (session, key): (String, String) = (row.get(0)?, row.get(1)?);
    let (sent, until): (bool, i64) = (row.get(2)?, row.get(3)?);
    let read = || {
        Some(SpentKey {
            session: SessionId::new(session),
            key: PromptKey::try_from(key).ok()?,
            sent,
            kept_until: u64::try_from(until).ok()?,
        })
    };
    Ok(read())
}

impl SqliteStore {
    /// Every queue kept, the damaged rows left out.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the read.
    pub(crate) fn queues(&self) -> Result<QueueKept, Error> {
        Ok(QueueKept {
            rows: rows(&self.conn, PROMPTS, [], READ, prompt)?,
            spent: rows(&self.conn, SPENT, [], READ, spent)?,
        })
    }

    /// Keeps one change in one transaction: the prompts that leave with their keys kept, a prompt
    /// put, those moved or marked, and the keys whose day is over forgotten.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the write (a session not known among them); then
    /// nothing of it is kept.
    pub(crate) fn save_queue(&mut self, write: &QueueWrite) -> Result<(), Error> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(Error::sqlite("begin saving a queue"))?;
        let session = write.session.as_str();
        for (key, sent) in &write.gone {
            let row = params![session, key.as_str()];
            exec(&tx, DROP, row, "take a prompt off a queue")?;
            let row = params![session, key.as_str(), sent, stored(write.kept_until)];
            exec(&tx, SPEND, row, "keep a spent key")?;
        }
        if let Some(put) = &write.put {
            let row = params![
                session,
                put.key.as_str(),
                put.place,
                put.device.as_str(),
                stored(put.at),
                put.prompt.to_string(),
                put.going,
            ];
            exec(&tx, PUT, row, "put a prompt in a queue")?;
        }
        for (key, place, going) in &write.moved {
            let row = params![session, key.as_str(), place, going];
            exec(&tx, MOVE, row, "move a prompt in its queue")?;
        }
        exec(&tx, FORGET, params![stored(write.now)], "forget spent keys")?;
        tx.commit().map_err(Error::sqlite("commit a queue"))?;
        if !write.gone.is_empty() {
            self.empty_log();
        }
        Ok(())
    }

    /// Whether a prompt waits in the queue of the session `id`.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the read.
    pub(crate) fn waits(&self, id: &str) -> Result<bool, Error> {
        let read = self.conn.query_row(WAITS, [id], |row| row.get(0));
        read.map_err(Error::sqlite(READ))
    }

    /// Moves the write-ahead log into the file and empties it: what was deleted is overwritten in
    /// the file (`secure_delete`), and would stand in the log until later writes went over it. The
    /// change is kept already, so a log another process reads just then is left for the next time.
    pub(crate) fn empty_log(&self) {
        let emptied = self
            .conn
            .query_row("pragma wal_checkpoint(truncate)", [], |_| Ok(()));
        drop(emptied);
    }
}
