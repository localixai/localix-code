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
    Step {
        version: 9,
        kind: Kind::Plain,
        sql: "
  -- The person's work (`_ai.localix/work/*`). Each project's identity, apart from `projects`
  -- (the recent list, rewritten whole), so leaving that list never loses a task: an id the
  -- daemon made, the root by its real path, when it was made in milliseconds since the Unix
  -- epoch.
  create table project_ids (
    id text primary key not null,
    root text not null unique,
    made integer not null
  );
  -- Each task: its project, its title, its revision (1 when made), when it was made and last
  -- changed, when it was archived (null while it is not), and its chat (one of the daemon's
  -- sessions and the harness it runs in, both or neither; one chat is one task's at most).
  create table work (
    id text primary key not null,
    project text not null references project_ids (id),
    title text not null,
    revision integer not null,
    made integer not null,
    updated integer not null,
    archived integer,
    session text unique,
    harness text,
    check ((session is null) = (harness is null))
  );
  create index work_by_project on work (project, updated);
  -- A day's receipts of changes: one device's operation, its params and its answer as JSON
  -- text, kept until a moment in milliseconds since the Unix epoch.
  create table work_receipts (
    device text not null,
    operation text not null,
    body text not null,
    answer text not null,
    kept_until integer not null,
    primary key (device, operation)
  );
",
    },
    Step {
        version: 10,
        kind: Kind::Plain,
        sql: "
  -- What a task links to (`resources`): a file under its root (`target` its path), a branch of a
  -- repository under it (`target` the repository's path, '' for the root's own; `branch`) or a
  -- terminal (`target` its id), in the order added (`place`). A link is a reference only; it
  -- goes with its task.
  create table work_resources (
    work text not null,
    place integer not null,
    kind text not null check (kind in ('file', 'gitBranch', 'terminal')),
    target text not null,
    branch text not null default '',
    primary key (work, kind, target, branch)
  );
  create index work_resources_by_work on work_resources (work, place);
",
    },
    Step {
        version: 11,
        kind: Kind::Plain,
        sql: "
  -- The board of the work: each task's column (`backlog`, `todo`, `doing`, `review`, `done`,
  -- `discarded`), its place in it (the lowest first), its note, the worker that holds it, why it
  -- is blocked and what was handed in ('' for none of these); each project's limit of tasks one
  -- worker holds in `doing`. A task kept before is put in `backlog`, in the order the tasks of
  -- its project were made, 2^20 apart.
  alter table work add column board_column text not null default 'backlog';
  alter table work add column ord integer not null default 0;
  alter table work add column note text not null default '';
  alter table work add column worker text not null default '';
  alter table work add column blocked text not null default '';
  alter table work add column result text not null default '';
  update work set ord = 1048576 * (
    select count(*) from work as earlier
    where earlier.project = work.project
      and (earlier.made < work.made or (earlier.made = work.made and earlier.id <= work.id))
  ) where ord = 0;
  alter table project_ids add column doing_limit integer not null default 1;
  -- A task's last steps, the oldest at the lowest place: when, who (`person`, `agent`, or
  -- `worker` with its name), from which device, the column it moved to and what was said (null
  -- for none). They go with their task.
  create table work_steps (
    work text not null,
    place integer not null,
    at integer not null,
    by_kind text not null,
    by_name text not null default '',
    device text not null,
    to_column text,
    text text,
    primary key (work, place)
  );
",
    },
    Step {
        version: 12,
        kind: Kind::Plain,
        sql: "
  -- Where each session came from: `made` through the daemon (a client's `session/new`), `found`
  -- in its harness's own list (started elsewhere); null for one kept before this step, whose
  -- origin is unknown and stays so.
  alter table sessions add column origin text check (origin in ('made', 'found'));
",
    },
    Step {
        version: 13,
        kind: Kind::Plain,
        sql: "
  -- What the list shows of a session the daemon made, now that the store is the list (LXD-051):
  -- its own title (its harness's, else its first prompt's first line), when it was made, when the
  -- person last wrote in it (the list's order: a row moves only when the person writes) and when
  -- its last message came (the time shown), each in Unix milliseconds. Null for every row before
  -- this step: nothing is made up for them (M8).
  alter table sessions add column auto_title text;
  alter table sessions add column created_at integer;
  alter table sessions add column prompted_at integer;
  alter table sessions add column message_at integer;
",
    },
    Step {
        version: 14,
        kind: Kind::Plain,
        sql: "
  -- The prompts that wait in a session's queue (LXD-060), the lowest place first: its key, the
  -- device that put it, when (Unix milliseconds), its content blocks as JSON, and 1 in going once
  -- it is on its way to the agent, so a daemon that stops then knows it may have gone.
  create table queue (
    session text not null references sessions (id) on delete cascade,
    key text not null,
    place integer not null,
    device text not null,
    at integer not null,
    prompt text not null,
    going integer not null check (going in (0, 1)),
    primary key (session, key)
  );
  -- The keys of prompts that left their queue, for a day: 1 in sent when the agent took it, 0
  -- when it was taken out. A prompt put again under one adds nothing.
  create table queue_spent (
    session text not null references sessions (id) on delete cascade,
    key text not null,
    sent integer not null check (sent in (0, 1)),
    kept_until integer not null,
    primary key (session, key)
  );
",
    },
    Step {
        version: 15,
        kind: Kind::Plain,
        sql: "
  -- 1 for a system session, an application's own question to an agent (LXD-062), else 0. One is
  -- kept only until its harness has deleted it, so that a daemon that ended first still can.
  alter table sessions add column system integer not null default 0 check (system in (0, 1));
",
    },
    Step {
        version: 16,
        kind: Kind::Plain,
        sql: "
  -- 1 for an application's own dialog (LXD-062), else 0: kept as a chat is, and in no list.
  alter table sessions add column aside integer not null default 0 check (aside in (0, 1));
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
