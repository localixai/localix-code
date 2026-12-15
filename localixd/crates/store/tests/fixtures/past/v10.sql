pragma journal_mode = wal;
begin;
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
  -- The models the person starred (`_ai.localix/models/favorites`), the first starred at the
  -- lowest position; a value is a model option's value, kept as it came.
  create table favorites (
    position integer primary key,
    value text not null unique
  );
  -- The settings the person's clients keep (`_ai.localix/prefs/get`): each key with its value
  -- as JSON text, never read by the daemon.
  create table prefs (
    key text primary key not null,
    value text not null
  );
  -- The projects the person opened (`_ai.localix/projects/list`): each root by its real path,
  -- its place among the pinned (the first pinned lowest; null when not pinned), when a client
  -- last opened it in milliseconds since the Unix epoch, and whether it held `.git` then.
  create table projects (
    path text primary key not null,
    pinned integer,
    opened integer not null,
    repo integer not null
  );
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
  create table work_resources (
    work text not null,
    place integer not null,
    kind text not null check (kind in ('file', 'gitBranch', 'terminal')),
    target text not null,
    branch text not null default '',
    primary key (work, kind, target, branch)
  );
  create index work_resources_by_work on work_resources (work, place);
  pragma user_version = 10;
commit;
insert into sessions (id, harness, harness_session, cwd, kept) values ('2ebebf9b-244e-4ce8-89d2-3a28a69a3541', 'claude-code', 'sess-one', '/home/p/app', 1);
insert into sessions (id, harness, harness_session, cwd, kept) values ('af4a1967-ae00-4173-b606-a2e68a8ccfac', 'codex', 'thr_1', '/home/p/other', 1);
update sessions set title = 'Fix the login' where id = 'af4a1967-ae00-4173-b606-a2e68a8ccfac';
insert into sessions (id, harness, harness_session, cwd, kept) values ('c6b7d407-4368-4d36-af1c-43a0c239362d', 'codex', 'gone', '/home/p/app', 0);
insert into sessions (id, harness, harness_session, cwd, kept) values ('033f6766-ef2a-4a5c-bc88-023b5d82d32b', 'claude-code', 'before', '/home/p/app', 1);
update sessions set harness = 'codex', harness_session = 'after', kept = 0 where id = '033f6766-ef2a-4a5c-bc88-023b5d82d32b';
delete from sessions where id = 'c6b7d407-4368-4d36-af1c-43a0c239362d';
insert into harness_facts (harness, facts) values ('codex', '{"options":[{"configId":"model","name":"Model","type":"select","currentValue":"gpt-5","options":[{"value":"gpt-5","name":"GPT-5"},{"value":"gpt-5-mini","name":"GPT-5 mini","description":"Faster"}]},{"configId":"fast","name":"Fast mode","type":"boolean","currentValue":false}],"optionsAt":"0.40.0"}');
update harness_facts set facts = '{"options":[{"configId":"model","name":"Model","type":"select","currentValue":"gpt-5","options":[{"value":"gpt-5","name":"GPT-5"},{"value":"gpt-5-mini","name":"GPT-5 mini","description":"Faster"}]},{"configId":"fast","name":"Fast mode","type":"boolean","currentValue":false}],"optionsAt":"0.40.0","authMethods":[{"type":"agent","methodId":"chatgpt","name":"Sign in with ChatGPT"}]}' where harness = 'codex';
insert into harness_facts (harness, facts) values ('claude-code', '{"authMethods":[{"type":"terminal","methodId":"login","name":"Log in","args":["/login"]}]}');
insert into harness_facts (harness, facts) values ('broken', '{not json');
insert into harness_facts (harness, facts) values ('wrong-shape', '{"options":[{"name":"no id"}]}');
insert into favorites (position, value) values (1, 'claude-opus-4-7');
insert into favorites (position, value) values (2, 'gpt-5-mini');
insert into favorites (position, value) values (3, 'openrouter/x-ai/grok:beta');
insert into favorites (position, value) values (4, 'gpt-5');
delete from favorites where value = 'gpt-5-mini';
insert into favorites (position, value) values (5, '');
insert into prefs (key, value) values ('chat.enter-sends', 'true');
insert into prefs (key, value) values ('desktop.theme', '"dark"');
insert into prefs (key, value) values ('desktop.theme', '"light"') on conflict (key) do update set value = '"light"';
insert into prefs (key, value) values ('vscode.location', '{"side":"right","width":320,"pinned":["chat","git"]}');
insert into prefs (key, value) values ('desktop.zoom', '1.25');
delete from prefs where key = 'desktop.zoom';
insert into prefs (key, value) values ('Not A Key', '1');
insert into prefs (key, value) values ('broken.value', '{not json');
insert into projects (path, pinned, opened, repo) values ('/home/p/app', null, 1765200000000, 1);
insert into projects (path, pinned, opened, repo) values ('/home/p/other', 1, 1765100000000, 1);
insert into projects (path, pinned, opened, repo) values ('/home/p/notes', null, 1765300000000, 0);
insert into projects (path, pinned, opened, repo) values ('/home/p/gone', null, 1765000000000, 1);
delete from projects where path = '/home/p/gone';
update projects set pinned = 2, opened = 1765400000000 where path = '/home/p/app';
insert into projects (path, pinned, opened, repo) values ('', null, 1765000000000, 0);
insert into projects (path, pinned, opened, repo) values ('/home/p/negative', null, -5, 0);
insert into projects (path, pinned, opened, repo) values ('/home/p/odd', null, 1765000000000, 7);
insert into project_ids (id, root, made) values ('p-7d1e', '/home/p/app', 1765500000000);
insert into project_ids (id, root, made) values ('p-02aa', '/home/p/other', 1765500001000);
insert into project_ids (id, root, made) values ('', '/home/p/empty', 1765500002000);
insert into project_ids (id, root, made) values ('p-neg', '/home/p/negative', -1);
insert into work (id, project, title, revision, made, updated, archived, session, harness) values ('w-91c4', 'p-7d1e', 'Fix the login flow', 1, 1765500010000, 1765500010000, null, 'af4a1967-ae00-4173-b606-a2e68a8ccfac', 'codex-acp');
update work set title = 'Fix the login and sign-up', revision = 2, updated = 1765500020000 where id = 'w-91c4';
insert into work (id, project, title, revision, made, updated, archived, session, harness) values ('w-5b03', 'p-7d1e', 'Read the terminal only', 1, 1765500011000, 1765500011000, null, null, null);
update work set revision = 2, updated = 1765500030000, archived = 1765500030000 where id = 'w-5b03';
insert into work (id, project, title, revision, made, updated, archived, session, harness) values ('w-e610', 'p-02aa', 'Same name, other clone', 1, 1765500012000, 1765500012000, null, null, null);
insert into work (id, project, title, revision, made, updated, archived, session, harness) values ('w-zero', 'p-7d1e', 'No revision', 0, 1765500013000, 1765500013000, null, null, null);
insert into work (id, project, title, revision, made, updated, archived, session, harness) values ('w-neg', 'p-7d1e', 'Negative moment', 1, -5, 1765500014000, null, null, null);
insert into work (id, project, title, revision, made, updated, archived, session, harness) values ('w-badh', 'p-7d1e', 'A harness that does not parse', 1, 1765500015000, 1765500015000, null, 'b7e2c3d4-0000-4000-8000-000000000001', 'Not A Harness');
insert into work_receipts (device, operation, body, answer, kept_until) values ('local', 'op-1', '{"root":"/home/p/app","title":"Fix the login flow"}', '{"work":{"workId":"w-91c4"}}', 1765586410000);
insert into work_receipts (device, operation, body, answer, kept_until) values ('phone', 'op-1', '{"workId":"w-5b03","revision":1,"archived":true}', '{"work":{"workId":"w-5b03"}}', 1765586430000);
insert into work_receipts (device, operation, body, answer, kept_until) values ('Not A Device', 'op-2', '{}', '{}', 1765586430000);
insert into work_receipts (device, operation, body, answer, kept_until) values ('local', 'op-neg', '{}', '{}', -1);
insert into work_resources (work, place, kind, target, branch) values ('w-91c4', 0, 'file', 'src/login.rs', '');
insert into work_resources (work, place, kind, target, branch) values ('w-91c4', 1, 'gitBranch', '', 'fix/login');
insert into work_resources (work, place, kind, target, branch) values ('w-91c4', 2, 'terminal', 't-4c1d', '');
insert into work_resources (work, place, kind, target, branch) values ('w-91c4', 3, 'file', 'gone/../x', '');
insert into work_resources (work, place, kind, target, branch) values ('w-91c4', 4, 'gitBranch', 'crates/vendored', 'release/1.0');
insert into work_resources (work, place, kind, target, branch) values ('w-91c4', 5, 'gitBranch', '', 'bad..name');
insert into work_resources (work, place, kind, target, branch) values ('w-e610', 0, 'file', 'README.md', '');
insert into work_resources (work, place, kind, target, branch) values ('w-none', 0, 'file', 'orphan.txt', '');
pragma wal_checkpoint(truncate);
