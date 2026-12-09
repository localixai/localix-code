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
  pragma user_version = 7;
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
pragma wal_checkpoint(truncate);
