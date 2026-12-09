-- user_version 8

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

-- table projects on projects
CREATE TABLE projects (
    path text primary key not null,
    pinned integer,
    opened integer not null,
    repo integer not null
  )

-- index sqlite_autoindex_projects_1 on projects, made by SQLite

-- table sessions on sessions
CREATE TABLE sessions (
    id text primary key,
    harness text not null,
    harness_session text not null,
    cwd text not null,
    -- A title the person gave it; a harness's own never overwrites it.
    title text,
    -- 1 once its harness keeps it (a turn, or the harness listed it), else 0.
    kept integer not null,
    unique (harness, harness_session)
  )

-- index sqlite_autoindex_sessions_1 on sessions, made by SQLite

-- index sqlite_autoindex_sessions_2 on sessions, made by SQLite
