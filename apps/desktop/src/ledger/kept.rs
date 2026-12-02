//! What a pane keeps to open again as it was: where it is (a file moved, a shell's folder), what a
//! tab of a kind shows (a chat's session), and a terminal's last screen.

use std::path::Path;

use rusqlite::{Connection, OptionalExtension, Transaction, params};

use super::{Row, failed};

/// Pane `row` is at `path` now (a file moved, a terminal's shell gone to another folder), titled
/// `title` when one is given: where it opens again from.
///
/// # Errors
/// The store refused it.
pub fn moved(tx: &Transaction<'_>, row: Row, title: Option<&str>, at: &Path) -> Result<(), String> {
    let set = "UPDATE panes SET title = COALESCE(?2, title), cwd = ?3 WHERE id = ?1";
    let at = at.display().to_string();
    tx.execute(set, params![row, title, at])
        .map(drop)
        .map_err(|why| failed(&why))
}

/// Pane `row`, a tab of a kind that draws itself, shows `shown` now (a chat: its session), none
/// when it shows nothing of its own yet: what it opens again on after a restart. Never a visit:
/// the address field suggests only pages.
///
/// # Errors
/// The store refused it.
pub fn shows(tx: &Transaction<'_>, row: Row, shown: Option<&str>) -> Result<(), String> {
    (tx.execute(
        "UPDATE panes SET url = ?2 WHERE id = ?1",
        params![row, shown],
    ))
    .map(drop)
    .map_err(|why| failed(&why))
}

/// Terminal `row`'s screen, `text`, kept `now`: shown again when it is restored.
///
/// # Errors
/// The store refused it.
pub fn keep_screen(tx: &Transaction<'_>, row: Row, text: &str, now: u64) -> Result<(), String> {
    tx.execute(
        "INSERT INTO screens (pane, text, at) VALUES (?1, ?2, ?3)
         ON CONFLICT (pane) DO UPDATE SET text = excluded.text, at = excluded.at",
        params![row, text, now],
    )
    .map_err(|why| failed(&why))?;
    Ok(())
}

/// The screen terminal `row` showed last, when it was kept.
///
/// # Errors
/// The store could not be read.
pub fn screen(db: &Connection, row: Row) -> Result<Option<String>, String> {
    db.query_row("SELECT text FROM screens WHERE pane = ?1", [row], |found| {
        found.get(0)
    })
    .optional()
    .map_err(|why| failed(&why))
}
