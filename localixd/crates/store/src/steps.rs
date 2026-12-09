//! The steps that bring a `daemon.db` from the oldest released format to this daemon's
//! (AGENTS.md, "Migrations of the store", M1-M3): forward only, appended in order, each keyed by
//! the version it produces. A step once released is never edited or removed; a mistake in one is
//! put right by a new step. `migrations.lock` records the SHA-256 of [`BASELINE`] and of every
//! step's text, and a test fails when an entry it holds changes or goes (`steps/tests.rs`).
//!
//! A new file is [`BASELINE`] and then every step, the same texts a migrated file passes through,
//! so a fresh file and a migrated one are equal by construction (M3).

/// What a step's SQL does to the tables, which decides how the runner wraps it (M7).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Kind {
    /// Adds what was not there (a table, an index, a column `alter table` can add) or changes
    /// rows in place: run as it is.
    Plain,
    /// Rebuilds a table by SQLite's twelve steps (a new table under a new name, the rows copied,
    /// the old one dropped, the new one renamed, its indexes made again): run with foreign keys
    /// off around the transaction and the file checked before it commits.
    Rebuild,
}

/// One step: its SQL, run in one transaction with `pragma user_version = version`.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Step {
    /// The format the step produces; the step before it produced `version - 1`.
    pub(crate) version: u32,
    /// How the runner wraps it.
    pub(crate) kind: Kind,
    /// Its statements. A data change in it is bounded SQL over the file alone, written so that
    /// running it twice leaves what running it once did (M8).
    pub(crate) sql: &'static str,
}

/// The oldest format any released daemon wrote (localixd 0.1.0 to 0.6.1 all wrote it): the
/// format every migration starts from. Older numbers were never released and are refused.
pub(crate) const BASELINE_VERSION: u32 = 5;

/// The tables of [`BASELINE_VERSION`], then its version, byte for byte as the released daemons
/// made them (immutable: `migrations.lock`). Its own `pragma` is part of the released text; a
/// step's version is set by the runner.
pub(crate) const BASELINE: &str = "
  create table sessions (
    id text primary key,
    harness text not null,
    harness_session text not null,
    cwd text not null,
    -- A title the person gave it; a harness's own never overwrites it.
    title text,
    -- 1 once its harness keeps it (a turn, or the harness listed it), else 0.
    kept integer not null,
    unique (harness, harness_session)
  );
  create table harness_facts (
    harness text primary key,
    facts text not null
  );
  pragma user_version = 5;
";

/// Every step, in the order of the versions they produce, one apart from [`BASELINE_VERSION`].
pub(crate) const STEPS: &[Step] = &[
    Step {
        version: 6,
        kind: Kind::Plain,
        sql: "
  -- The models the person starred (`_ai.localix/models/favorites`), the first starred at the
  -- lowest position; a value is a model option's value, kept as it came.
  create table favorites (
    position integer primary key,
    value text not null unique
  );
",
    },
    Step {
        version: 7,
        kind: Kind::Plain,
        sql: "
  -- The settings the person's clients keep (`_ai.localix/prefs/get`): each key with its value
  -- as JSON text, never read by the daemon.
  create table prefs (
    key text primary key not null,
    value text not null
  );
",
    },
    Step {
        version: 8,
        kind: Kind::Plain,
        sql: "
  -- The projects the person opened (`_ai.localix/projects/list`): each root by its real path,
  -- its place among the pinned (the first pinned lowest; null when not pinned), when a client
  -- last opened it in milliseconds since the Unix epoch, and whether it held `.git` then.
  create table projects (
    path text primary key not null,
    pinned integer,
    opened integer not null,
    repo integer not null
  );
",
    },
];

/// The version the last step produces: the format this daemon writes.
pub(crate) const LATEST: u32 = match STEPS.last() {
    Some(step) => step.version,
    None => BASELINE_VERSION,
};

#[cfg(test)]
mod tests;
