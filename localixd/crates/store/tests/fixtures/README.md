# Fixtures of `localixd-store`

The store's on-disk format, recorded. The format is a contract of its own: a machine's
`daemon.db` must open with every session id its clients hold, so a build never reads a file of its
own version differently from the build that wrote it, and a file an older release wrote is
migrated to this one with nothing lost (`AGENTS.md`, "Migrations of the store", M1-M9).

| File                   | Holds                                                                                                                                                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `recorded-format.db`   | a `daemon.db` of the current `STORE_VERSION`, 12 (`pragma user_version`), the tables `sessions` (`id`, `harness`, `harness_session`, `cwd`, `title`, `kept`, `origin`: `made`, `found` or null, step 12), `harness_facts` (`harness`, `facts` as a JSON object), `favorites` (`position`, `value`: the starred models, the first starred at the lowest position) `prefs` (`key`, `value` as JSON text: the settings the person's clients keep) and `projects` (`path`, `pinned` the place among the pinned or null, `opened` in Unix milliseconds, `repo` 0 or 1: the projects the person opened), `project_ids` (`id`, `root`, `made`: a project's own id), `work` (`id`, `project`, `title`, `revision`, `made`, `updated`, `archived` or null, `session` and `harness` both or neither: the person's tasks and their chats) `work_receipts` (`device`, `operation`, `body`, `answer`, `kept_until`: what a change answered, for a day) and `work_resources` (`work`, `place`, `kind`, `target`, `branch`: a task's links in the order added) and `work_steps` (`work`, `place`, `at`, `by_kind`, `by_name`, `device`, `to_column`, `text`: a task's last steps), `work` also holding `board_column`, `ord`, `note`, `worker`, `blocked`, `result` and `project_ids` `doing_limit` (step 11, the board), in WAL mode with an empty WAL: three sessions (two kept by their harness, one rebound and not kept; one found, one made, one kept before step 12 with no origin), one removed, facts for two harnesses, three models starred (one more starred and taken away, one row with no value damaged by hand), three settings (one set twice, one more set and removed, a row whose key is no key and one whose value is no JSON, damaged by hand), three projects (one pinned later and opened again, one forgotten, three rows damaged by hand: an empty path, a negative moment, a `repo` neither 0 nor 1), two harness rows damaged by hand, two project ids, three tasks (one archived, one with a chat, damaged rows read as nothing: no revision, a negative moment, a chat's harness that does not parse), their links (a file, a branch of the root's repository and one under it, a terminal; damaged: a path with a `..` part, a branch Git refuses, a link of no task), the board (a project's limit of 3 and one of 0, damaged; a task in `doing` held by a worker, blocked, with a two-line note and four steps by the person, a worker and the agent; one in `done` with a result; damaged: a column no build knows, a worker named `person`, a negative place, and steps with a negative moment, an unknown actor, a device that does not parse, an unknown column, a worker named `agent`, a step of no task), two receipts of two devices |
| `recorded-format.sql`  | the statements the file was made with by hand, in order (`sqlite3 recorded-format.db < recorded-format.sql`), to review it by                                                                                                                       |
| `recorded-format.json` | what the file reads back as: each session's record, the removed id, each harness's facts (the damaged rows and a harness never seen as nothing known), the starred models in their order, the settings by key and the projects by path (the damaged rows as nothing), the project ids, tasks and receipts |
| `past/v<N>.db`, `.sql`, `.json` | the recording of every version that was once current, as above: `v5` is the file every released daemon from 0.1.0 to 0.6.1 wrote (the tables `sessions` and `harness_facts`), taken unchanged from the release's own fixture; `v6` added `favorites`, `v7` `prefs`, `v8` `projects`, `v9` the work's tables, `v10` the work's links, `v11` the board |
| `schema-current.sql`   | the current schema: `pragma user_version`, then each entry of `sqlite_schema` (a table before its indexes, in the order of their names, without page numbers) as SQLite keeps it, trailing spaces cut (`tests/store/golden.rs` writes the same form) |

`tests/store/recorded_format.rs` opens a copy of the current file and holds the store to its JSON,
then writes to it. `tests/store/golden.rs` holds a new file and the current recording to
`schema-current.sql`; `tests/store/migrations.rs` opens a copy of every past file, holds it to
`schema-current.sql` and to its own JSON (a recording made before a table holds nothing of it:
`v5` no starred models, `v5` and `v6` no settings, `v5` to `v7` no projects, `v5` to `v8` no work, `v5` to `v10` no task's place; every past file's sessions read as `unknown` origin: the board step's places are checked by `the_board_step_puts_every_task_in_backlog_in_the_order_made`), checks the copy
kept beside it, and opens it again to see nothing more is done. These files are the contract the
code is held to, never regenerated from another program and never edited to make a test pass.

## Changing the format: a new step

A change to the format is a new step; a released step is never edited (M2). In one change:

1. **Keep the current recording.** Move `recorded-format.db`, `.sql` and `.json` to
   `past/v<current>.db`, `.sql` and `.json` unchanged (`git mv`). The past files are never
   changed again.
2. **Add the step.** Append a `Step` to `STEPS` in `src/steps.rs` with `version` one above the
   last, its SQL (no `pragma user_version`: the runner sets it in the step's transaction, M4),
   and its kind: `Plain` for what `alter table` can add (a table, an index, a column) or a data
   change in place; `Rebuild` for a table changed any other way, written as SQLite's twelve steps
   (create `new_<table>`, copy the rows, drop the old, rename, make its indexes again; M7). A
   data change is bounded SQL over the file alone and safe to run twice (M8). `STORE_VERSION`
   follows the last step by itself.
3. **Lock it.** Run `cargo test -p localixd-store`: `every_step_has_its_line_in_the_lock` fails
   and prints the line; append it to `crates/store/migrations.lock`. Never change a line above it.
4. **Record the new current file by hand.** Write `recorded-format.sql` from the old one: the
   new schema as the tables appear after the step (the same text as the baseline and the steps,
   so its `sqlite_schema` equals a migrated file's), the new version, and rows that exercise what
   changed, then make the file:

   ```sh
   rm -f recorded-format.db && sqlite3 recorded-format.db < recorded-format.sql
   ```

   and write `recorded-format.json` by hand from what the file must read back as. Review both.
5. **Record the schema.** Write `schema-current.sql` for the new version in the form above (the
   failing `a_new_file_has_the_current_schema` shows the dump a new file gives; check it says
   what the step meant before taking it).
6. **Say it.** `README.md` of this folder (the table above), `CHANGELOG.md` under
   `[Unreleased]` (the file is migrated in place, the copy beside it), `docs/running.md` (the
   format's number).

`cargo test -p localixd-store` then holds every past file through every step to the new schema
with its rows (M9), and `every_version_once_current_has_a_recording` fails while step 1 is
missing.
