//! The migration files as the rules read them: each Postgres adapter's directory of AGENTS.md,
//! Migrations, each file's name, text, version, whether it is a no-transaction file, and its
//! statements.

use std::path::{Path, PathBuf};

use crate::lexer::{Stmt, statements};

/// The Postgres adapters, one per context, relative to the workspace root: each holds its
/// `migrations/` and its checksum snapshot `migrations.sum`.
pub(crate) const ADAPTERS: &[&str] = &["crates/relay-postgres", "crates/session-postgres"];
/// sqlx's directive for a file run outside a transaction, the whole first line.
pub(crate) const NO_TRANSACTION: &str = "-- no-transaction";

/// The workspace root: the parent of this crate's folder.
pub(crate) fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..")
}

/// One migration file.
pub(crate) struct Migration {
    /// The file name.
    pub(crate) file: String,
    /// Its bytes, as sqlx checksums them.
    pub(crate) bytes: Vec<u8>,
    /// Its statements.
    pub(crate) stmts: Vec<Stmt>,
    /// Whether its first line starts like sqlx's directive (sqlx reads it so).
    pub(crate) no_tx: bool,
    /// Whether its first line is exactly the directive.
    pub(crate) exact_directive: bool,
}

/// Every entry of `adapter`'s migrations directory by name, sorted, or why there is none to check.
pub(crate) fn entries(adapter: &str) -> Result<Vec<(String, PathBuf)>, String> {
    let dir = root().join(adapter).join("migrations");
    let read = std::fs::read_dir(&dir)
        .map_err(|e| format!("{adapter}/migrations cannot be read ({e}): AGENTS.md, Migrations"))?;
    let mut out: Vec<(String, PathBuf)> = read
        .filter_map(Result::ok)
        .map(|e| (e.file_name().to_string_lossy().into_owned(), e.path()))
        .collect();
    out.sort();
    if out
        .iter()
        .any(|(n, _)| Path::new(&n).extension().is_some_and(|x| x == "sql"))
    {
        Ok(out)
    } else {
        Err(format!("{adapter}/migrations holds no migration file"))
    }
}

/// The `.sql` files of `adapter`'s directory, read; the test fails when there are none.
pub(crate) fn migrations(adapter: &str) -> Vec<Migration> {
    let list = entries(adapter).unwrap_or_else(|e| panic!("{e}"));
    list.into_iter()
        .filter(|(n, p)| Path::new(&n).extension().is_some_and(|x| x == "sql") && p.is_file())
        .map(|(file, path)| {
            let bytes = std::fs::read(&path).unwrap_or_default();
            let text = String::from_utf8_lossy(&bytes).into_owned();
            let first = text.lines().next().unwrap_or_default();
            Migration {
                no_tx: text.starts_with(NO_TRANSACTION),
                exact_directive: first.trim_end_matches('\r') == NO_TRANSACTION,
                stmts: statements(&text),
                file,
                bytes,
            }
        })
        .collect()
}

/// The version of a file name: its digits before the first `_`.
pub(crate) fn version(file: &str) -> Option<u64> {
    file.split_once('_').and_then(|(n, _)| n.parse().ok())
}

/// Whether `s` is a lowercase identifier, `[a-z][a-z0-9_]*`.
pub(crate) fn lower_ident(s: &str) -> bool {
    s.chars().next().is_some_and(|c| c.is_ascii_lowercase())
        && s.chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
}

/// A table name for comparing: lowercase, dotted.
pub(crate) fn key(parts: &[String]) -> String {
    parts.join(".").to_ascii_lowercase()
}

/// The tables `CREATE TABLE` makes in the statements before `upto` (all when `None`).
pub(crate) fn created_tables(stmts: &[Stmt], upto: Option<usize>) -> Vec<String> {
    stmts
        .iter()
        .take(upto.unwrap_or(stmts.len()))
        .filter_map(|s| create_table_name(s).map(|(parts, _)| key(&parts)))
        .collect()
}

/// `CREATE [UNLOGGED] TABLE [IF NOT EXISTS] <name>`: the name and the index after it.
pub(crate) fn create_table_name(s: &Stmt) -> Option<(Vec<String>, usize)> {
    let at = if s.starts(&["create", "table"]) {
        2
    } else if s.starts(&["create", "unlogged", "table"]) {
        3
    } else {
        return None;
    };
    Some(s.name_at(s.skip(at, &[&["if", "not", "exists"]])))
}

/// `ALTER TABLE [IF EXISTS] [ONLY] <name>`: the name and the index after it.
pub(crate) fn alter_table_name(s: &Stmt) -> Option<(Vec<String>, usize)> {
    s.starts(&["alter", "table"])
        .then(|| s.name_at(s.skip(2, &[&["if", "exists"], &["only"]])))
}

/// A `CREATE [UNIQUE] INDEX [CONCURRENTLY] [IF NOT EXISTS] [<name>] ON [ONLY] <table>` statement.
pub(crate) struct CreateIndex {
    pub(crate) unique: bool,
    pub(crate) concurrently: bool,
    pub(crate) if_not_exists: bool,
    pub(crate) name: Option<String>,
    pub(crate) table: Vec<String>,
}

/// The parts of a `CREATE INDEX` statement, or nothing for another statement.
pub(crate) fn create_index(s: &Stmt) -> Option<CreateIndex> {
    let unique = s.starts(&["create", "unique", "index"]);
    if !unique && !s.starts(&["create", "index"]) {
        return None;
    }
    let mut i = if unique { 3 } else { 2 };
    let concurrently = s.kw(i) == "concurrently";
    i = s.skip(i, &[&["concurrently"]]);
    let if_not_exists = s.starts_at(i, &["if", "not", "exists"]);
    i = s.skip(i, &[&["if", "not", "exists"]]);
    let name = (s.kw(i) != "on").then(|| s.name_at(i).0.join("."));
    let on = (i..s.toks.len()).find(|&j| s.kw(j) == "on")?;
    let table = s.name_at(s.skip(on + 1, &[&["only"]])).0;
    Some(CreateIndex {
        unique,
        concurrently,
        if_not_exists,
        name,
        table,
    })
}
