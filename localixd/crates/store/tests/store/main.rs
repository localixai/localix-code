//! The store's evidence, one test binary:
//!
//! - `port`: the whole port this adapter serves, as `contracts` is to define it (today
//!   `contracts` names two of its calls), and the facts type it carries;
//! - `fake`: an in-memory store over `BTreeMap`s, the model;
//! - `contract`: the port's contract suite, run on the fake, on SQLite in memory and on disk;
//! - `model`: proptest: any sequence of calls gives the SQLite store's answers and the model's;
//! - `found`: a session an agent had of its own, kept by an older daemon, is read and stays so;
//! - `listed`: past the most the list reads at a start, the chats last written in are the ones read;
//! - `favorites`: the starred models: their order, whole replacement, persistence, damaged rows;
//! - `prefs`: the person's settings: set, set again, removed, any JSON, persistence, damaged rows;
//! - `projects`: the projects opened: whole replacement, persistence, damaged rows;
//! - `work`: the person's work: a change kept with its receipt in one transaction, or nothing;
//! - `work_board`: the board of the work: a task's column, place, note, worker and steps, the
//!   tasks renumbered for it, a project's limit, the steps' bound;
//! - `disk`: the file's mode, version, persistence and refusals;
//! - `recorded_format`: a `daemon.db` in the recorded current format opens here with every id and
//!   fact;
//! - `golden`: a new file and the recorded one have the recorded current schema;
//! - `migrations`: every released format migrates to it with its rows and a copy kept; newer and
//!   never released ones refused untouched; failed steps and copies leave the file as it was;
//! - `crash`: a writer killed at random moments leaves the state after some whole call.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::print_stdout,
    clippy::unwrap_in_result,
    reason = "test code: a broken fixture is the test's failure (clippy.toml allows this in #[test] fns only)"
)]

mod contract;
mod crash;
mod disk;
mod fake;
mod favorites;
mod found;
mod golden;
mod listed;
mod migrations;
mod model;
mod port;
mod prefs;
mod projects;
mod recorded_format;
mod recorded_queue;
mod recorded_work;
mod work;
mod work_board;
