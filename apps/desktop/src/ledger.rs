//! The ledger of a project's panes, kept in the store: every pane the window opened for it (a
//! terminal, the board, a file, a chat), open or closed. A closed pane is the project's history;
//! the panes open when the app quit are the ones it opens again. A page of the built-in browser
//! there was is still read (`Kind::Page`) and opened no more. The desk writes it
//! (desk/ledger.rs); nothing here knows the window. Where a pane is shown (its tab) is the layout's (layout.rs).

mod agents;
mod kept;
mod names;

pub use agents::{AgentSession, agent_ended, agent_named, agent_of, agent_tried, keep_agent};

use std::path::{Path, PathBuf};

use rusqlite::{Connection, OptionalExtension, Transaction, params};

use crate::projects::ProjectId;
pub use kept::{keep_screen, moved, screen, shows};

/// A pane's row.
pub type Row = i64;

/// How many closed panes a project keeps.
const CLOSED_KEPT: usize = 200;
/// What a pane is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// A page of the built-in browser there was: read from an older ledger, opened no more.
    Page,
    Terminal,
    Board,
    File,
    /// A kind that draws itself (`crate::kind`), by its name: the ledger keeps the name and
    /// knows nothing more of it.
    Made(&'static str),
}

impl Kind {
    fn name(self) -> &'static str {
        match self {
            Self::Page => "page",
            Self::Terminal => "terminal",
            Self::Board => "board",
            Self::File => "file",
            Self::Made(name) => name,
        }
    }

    fn of(name: &str) -> Self {
        match name {
            "terminal" => Self::Terminal,
            "board" => Self::Board,
            "file" => Self::File,
            "page" | "" => Self::Page,
            made => Self::Made(names::known(made)),
        }
    }
}

/// A pane as the ledger keeps it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Pane {
    pub row: Row,
    pub project: ProjectId,
    pub kind: Kind,
    /// The agent that opened it; none: the person, or the project's own agent.
    pub agent: Option<String>,
    pub title: String,
    /// A page's address.
    pub url: Option<String>,
    /// A terminal's folder, or the file an editor's tab holds; and the program a terminal was
    /// opened with.
    pub cwd: Option<PathBuf>,
    pub command: Option<String>,
    pub opened: u64,
    /// When it closed; none while it is open (or was, when the app quit).
    pub closed: Option<u64>,
}

/// A pane opened: what is known of it then.
#[derive(Debug, Clone, Copy)]
pub struct Opened<'a> {
    pub project: ProjectId,
    pub kind: Kind,
    pub agent: Option<&'a str>,
    pub title: &'a str,
    pub url: Option<&'a str>,
    pub cwd: Option<&'a Path>,
    pub command: Option<&'a str>,
}

const COLUMNS: &str = "id, project, kind, agent, title, url, cwd, command, opened, closed";

fn pane(row: &rusqlite::Row<'_>) -> rusqlite::Result<Pane> {
    let kind: String = row.get(2)?;
    let cwd: Option<String> = row.get(6)?;
    Ok(Pane {
        row: row.get(0)?,
        project: row.get(1)?,
        kind: Kind::of(&kind),
        agent: row.get(3)?,
        title: row.get(4)?,
        url: row.get(5)?,
        cwd: cwd.map(PathBuf::from),
        command: row.get(7)?,
        opened: row.get(8)?,
        closed: row.get(9)?,
    })
}

/// What the store said, as the ledger's callers take it.
fn failed(why: &rusqlite::Error) -> String {
    why.to_string()
}

/// Pane `row`, left open by the run before, open again in this one: the same row, its history
/// and its place in its tab with it.
///
/// # Errors
/// The store refused it.
pub fn reopen(tx: &Transaction<'_>, row: Row) -> Result<(), String> {
    (tx.execute("UPDATE panes SET closed = NULL WHERE id = ?1", [row]))
        .map(drop)
        .map_err(|why| failed(&why))
}

/// Pane `opened`, `now`: its row, last of its project's.
///
/// # Errors
/// The store refused it.
pub fn open(tx: &Transaction<'_>, opened: &Opened<'_>, now: u64) -> Result<Row, String> {
    let place: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(place), 0) + 1 FROM panes WHERE project = ?1",
            [opened.project],
            |row| row.get(0),
        )
        .map_err(|why| failed(&why))?;
    tx.execute(
        "INSERT INTO panes (project, kind, agent, title, url, cwd, command, place, opened, shown)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
        params![
            opened.project,
            opened.kind.name(),
            opened.agent,
            opened.title,
            opened.url,
            opened.cwd.map(|cwd| cwd.display().to_string()),
            opened.command,
            place,
            now,
        ],
    )
    .map_err(|why| failed(&why))?;
    Ok(tx.last_insert_rowid())
}

/// Pane `row` is titled `title`; whether that is news.
///
/// # Errors
/// The store refused it.
pub fn titled(tx: &Transaction<'_>, row: Row, title: &str) -> Result<bool, String> {
    let changed = tx
        .execute(
            "UPDATE panes SET title = ?2 WHERE id = ?1 AND title <> ?2",
            params![row, title],
        )
        .map_err(|why| failed(&why))?;
    Ok(changed > 0)
}

/// Pane `row` closed `now`; its project keeps the newest closed panes only. The agent it ran
/// is let go of: what the person closed is never resumed.
///
/// # Errors
/// The store refused it.
pub fn close(tx: &Transaction<'_>, row: Row, now: u64) -> Result<(), String> {
    agent_ended(tx, row)?;
    tx.execute(
        "UPDATE panes SET closed = ?2 WHERE id = ?1 AND closed IS NULL",
        params![row, now],
    )
    .map_err(|why| failed(&why))?;
    tx.execute(
        "DELETE FROM panes WHERE closed IS NOT NULL
         AND project = (SELECT project FROM panes WHERE id = ?1)
         AND id NOT IN (SELECT id FROM panes WHERE closed IS NOT NULL
             AND project = (SELECT project FROM panes WHERE id = ?1)
             ORDER BY closed DESC, id DESC LIMIT ?2)",
        params![row, CLOSED_KEPT],
    )
    .map_err(|why| failed(&why))?;
    Ok(())
}

/// Pane `row` taken out of its project's ledger: it opened again, as a new pane (a closed one,
/// or one open when the app last quit).
///
/// # Errors
/// The store refused it.
pub fn forget(tx: &Transaction<'_>, row: Row) -> Result<(), String> {
    (tx.execute("DELETE FROM panes WHERE id = ?1", [row]))
        .map(drop)
        .map_err(|why| failed(&why))
}

/// Pane `row`, while it is kept.
///
/// # Errors
/// The store could not be read.
pub fn get(db: &Connection, row: Row) -> Result<Option<Pane>, String> {
    db.query_row(
        &format!("SELECT {COLUMNS} FROM panes WHERE id = ?1"),
        [row],
        pane,
    )
    .optional()
    .map_err(|why| failed(&why))
}

/// Project `project`'s panes, the latest first (by when each closed, else when it last showed,
/// else when it opened), `most` of them.
///
/// # Errors
/// The store could not be read.
pub fn past(db: &Connection, project: ProjectId, most: usize) -> Result<Vec<Pane>, String> {
    let mut statement = db
        .prepare_cached(&format!(
            "SELECT {COLUMNS} FROM panes WHERE project = ?1
             ORDER BY COALESCE(closed, shown, opened) DESC, id DESC LIMIT ?2"
        ))
        .map_err(|why| failed(&why))?;
    let rows = statement
        .query_map(params![project, most], pane)
        .map_err(|why| failed(&why))?;
    rows.collect::<Result<_, _>>().map_err(|why| failed(&why))
}

/// Project `project`'s panes not closed, in their order: the ones open when the app quit.
///
/// # Errors
/// The store could not be read.
pub fn left_open(db: &Connection, project: ProjectId) -> Result<Vec<Pane>, String> {
    let mut statement = db
        .prepare_cached(&format!(
            "SELECT {COLUMNS} FROM panes WHERE project = ?1 AND closed IS NULL ORDER BY place"
        ))
        .map_err(|why| failed(&why))?;
    let rows = statement
        .query_map([project], pane)
        .map_err(|why| failed(&why))?;
    rows.collect::<Result<_, _>>().map_err(|why| failed(&why))
}

#[cfg(test)]
#[path = "ledger_tests.rs"]
mod tests;
