-- user_version 16

-- table favorites on favorites
CREATE TABLE favorites (
    position integer primary key,
    value text not null unique
  )

-- index sqlite_autoindex_favorites_1 on favorites, made by SQLite

-- table harness_facts on harness_facts
CREATE TABLE harness_facts (
    harness text primary key,
    facts text not null
  )

-- index sqlite_autoindex_harness_facts_1 on harness_facts, made by SQLite

-- table prefs on prefs
CREATE TABLE prefs (
    key text primary key not null,
    value text not null
  )

-- index sqlite_autoindex_prefs_1 on prefs, made by SQLite

-- table project_ids on project_ids
CREATE TABLE project_ids (
    id text primary key not null,
    root text not null unique,
    made integer not null
  , doing_limit integer not null default 1)

-- index sqlite_autoindex_project_ids_1 on project_ids, made by SQLite

-- index sqlite_autoindex_project_ids_2 on project_ids, made by SQLite

-- table projects on projects
CREATE TABLE projects (
    path text primary key not null,
    pinned integer,
    opened integer not null,
    repo integer not null
  )

-- index sqlite_autoindex_projects_1 on projects, made by SQLite

-- table queue on queue
CREATE TABLE queue (
    session text not null references sessions (id) on delete cascade,
    key text not null,
    place integer not null,
    device text not null,
    at integer not null,
    prompt text not null,
    going integer not null check (going in (0, 1)),
    primary key (session, key)
  )

-- index sqlite_autoindex_queue_1 on queue, made by SQLite

-- table queue_spent on queue_spent
CREATE TABLE queue_spent (
    session text not null references sessions (id) on delete cascade,
    key text not null,
    sent integer not null check (sent in (0, 1)),
    kept_until integer not null,
    primary key (session, key)
  )

-- index sqlite_autoindex_queue_spent_1 on queue_spent, made by SQLite

-- table sessions on sessions
CREATE TABLE sessions (
    id text primary key,
    harness text not null,
    harness_session text not null,
    cwd text not null,
    -- A title the person gave it; a harness's own never overwrites it.
    title text,
    -- 1 once its harness keeps it (a turn, or the harness listed it), else 0.
    kept integer not null, origin text check (origin in ('made', 'found')), auto_title text, created_at integer, prompted_at integer, message_at integer, system integer not null default 0 check (system in (0, 1)), aside integer not null default 0 check (aside in (0, 1)),
    unique (harness, harness_session)
  )

-- index sqlite_autoindex_sessions_1 on sessions, made by SQLite

-- index sqlite_autoindex_sessions_2 on sessions, made by SQLite

-- table work on work
CREATE TABLE work (
    id text primary key not null,
    project text not null references project_ids (id),
    title text not null,
    revision integer not null,
    made integer not null,
    updated integer not null,
    archived integer,
    session text unique,
    harness text, board_column text not null default 'backlog', ord integer not null default 0, note text not null default '', worker text not null default '', blocked text not null default '', result text not null default '',
    check ((session is null) = (harness is null))
  )

-- index sqlite_autoindex_work_1 on work, made by SQLite

-- index sqlite_autoindex_work_2 on work, made by SQLite

-- index work_by_project on work
CREATE INDEX work_by_project on work (project, updated)

-- table work_receipts on work_receipts
CREATE TABLE work_receipts (
    device text not null,
    operation text not null,
    body text not null,
    answer text not null,
    kept_until integer not null,
    primary key (device, operation)
  )

-- index sqlite_autoindex_work_receipts_1 on work_receipts, made by SQLite

-- table work_resources on work_resources
CREATE TABLE work_resources (
    work text not null,
    place integer not null,
    kind text not null check (kind in ('file', 'gitBranch', 'terminal')),
    target text not null,
    branch text not null default '',
    primary key (work, kind, target, branch)
  )

-- index sqlite_autoindex_work_resources_1 on work_resources, made by SQLite

-- index work_resources_by_work on work_resources
CREATE INDEX work_resources_by_work on work_resources (work, place)

-- table work_steps on work_steps
CREATE TABLE work_steps (
    work text not null,
    place integer not null,
    at integer not null,
    by_kind text not null,
    by_name text not null default '',
    device text not null,
    to_column text,
    text text,
    primary key (work, place)
  )

-- index sqlite_autoindex_work_steps_1 on work_steps, made by SQLite
