//! The statements of every table, run one way: prepared once and cached on the connection (a
//! transaction passes as its connection), a failure naming what the daemon was doing. Beside them
//! the port's whole numbers as SQLite keeps them.

use rusqlite::{Connection, Params, Row};

use crate::Error;

/// Runs one statement that answers nothing; `op` says what it does, for its error.
pub(crate) fn exec(
    conn: &Connection,
    sql: &'static str,
    params: impl Params,
    op: &'static str,
) -> Result<(), Error> {
    conn.prepare_cached(sql)
        .and_then(|mut statement| statement.execute(params))
        .map(|_rows| ())
        .map_err(Error::sqlite(op))
}

/// Every row of a query in its order, without those `read` makes nothing of (damaged by hand,
/// S4); `op` says what is read, for the error.
pub(crate) fn rows<T>(
    conn: &Connection,
    sql: &'static str,
    params: impl Params,
    op: &'static str,
    read: fn(&Row<'_>) -> rusqlite::Result<Option<T>>,
) -> Result<Vec<T>, Error> {
    conn.prepare_cached(sql)
        .and_then(|mut statement| {
            statement
                .query_map(params, read)?
                .filter_map(Result::transpose)
                .collect()
        })
        .map_err(Error::sqlite(op))
}

/// A stored number as the port's: none when negative (damaged by hand).
pub(crate) fn whole(value: i64) -> Option<u64> {
    u64::try_from(value).ok()
}

/// A moment, a revision or a place as SQLite takes it; past `i64::MAX` it stays there.
pub(crate) fn stored(value: u64) -> i64 {
    i64::try_from(value).unwrap_or(i64::MAX)
}
