//! The storage rules of AGENTS.md, Layers, read from the sources, and their tests: the
//! store ports return boxed futures (`ports.rs`), nothing blocks on a future, nothing runs on a
//! timer, and the Postgres adapter embeds its migrations.

use std::path::{Path, PathBuf};

use crate::files::{code, name, read, root, working_files};
use crate::ports::ports_not_async;

/// The Postgres adapter.
const POSTGRES: &str = "crates/relay-postgres";
/// What blocks a thread on a future.
const BLOCKING: &[&str] = &[
    "block_on",
    "block_in_place",
    "now_or_never",
    "futures::executor",
    "pollster",
];
/// The files that may block on a future: each binary's entry point, which starts the runtime.
const ENTRIES: &[&str] = &["crates/relay-server/src/main.rs"];
/// What waits on time or runs beside the requests.
const TIMERS: &[&str] = &[
    "interval(",
    "interval_at(",
    "sleep(",
    "sleep_until(",
    "thread::spawn",
    "spawn_blocking",
];

/// The working Rust files of every crate's `src`.
fn crate_sources(root: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(root.join("crates")) else {
        return Vec::new();
    };
    let mut dirs: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .map(|e| e.path().join("src"))
        .filter(|p| p.is_dir())
        .collect();
    dirs.sort();
    dirs.iter().flat_map(|d| working_files(d)).collect()
}

/// Every working file of `crates/*/src` naming one of `words`, but `allowed`.
fn naming(root: &Path, words: &[&str], allowed: &dyn Fn(&str, &str) -> bool) -> Vec<String> {
    let mut wrong = Vec::new();
    for p in crate_sources(root) {
        let file = name(&p);
        let text = read(&p);
        for w in words {
            if code(&text).any(|l| l.contains(*w)) && !allowed(&file, w) {
                wrong.push(format!("{file}: {w}"));
            }
        }
    }
    wrong
}

/// Nothing blocks on a future but an entry point starting the runtime.
pub(crate) fn blocking_calls(root: &Path) -> Vec<String> {
    naming(root, BLOCKING, &|file, w| {
        ENTRIES.contains(&file) && w == "block_on"
    })
}

/// The `.sql` files of a directory, sorted.
fn sql_files(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut files: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "sql"))
        .collect();
    files.sort();
    files
}

/// No timer, sleep or background thread in the sources; no extension or cron in a migration.
pub(crate) fn background_work(root: &Path) -> Vec<String> {
    let mut wrong = Vec::new();
    if !root.join(POSTGRES).join("src").is_dir() {
        wrong.push(format!(
            "{POSTGRES}/src is missing: this rule covers the Postgres adapter"
        ));
    }
    wrong.extend(naming(root, TIMERS, &|_, _| false));
    for p in sql_files(&root.join(POSTGRES).join("migrations")) {
        let text: Vec<String> = read(&p)
            .lines()
            .map(|l| {
                l.split_once("--")
                    .map_or(l, |(head, _)| head)
                    .to_lowercase()
            })
            .collect();
        let text = text.join("\n");
        for w in ["create extension", "cron."] {
            if text.contains(w) {
                wrong.push(format!("{}: {w}", name(&p)));
            }
        }
    }
    wrong
}

fn depends_on_sqlx(manifest: &str) -> bool {
    manifest
        .parse::<toml::Table>()
        .ok()
        .and_then(|t| t.get("dependencies").and_then(|d| d.as_table()).cloned())
        .is_some_and(|deps| deps.contains_key("sqlx"))
}

/// The adapter depends on sqlx, has migration files and embeds them with `sqlx::migrate!`.
pub(crate) fn migrations_not_embedded(root: &Path) -> Vec<String> {
    let dir = root.join(POSTGRES);
    let mut wrong = Vec::new();
    if !depends_on_sqlx(&read(&dir.join("Cargo.toml"))) {
        wrong.push(format!("{POSTGRES}/Cargo.toml: no `sqlx` dependency"));
    }
    if sql_files(&dir.join("migrations")).is_empty() {
        wrong.push(format!("{POSTGRES}/migrations holds no .sql file"));
    }
    let embeds = working_files(&dir.join("src"))
        .iter()
        .any(|p| code(&read(p)).any(|l| l.contains("migrate!(")));
    if !embeds {
        wrong.push(format!("{POSTGRES}/src: no `sqlx::migrate!(…)`"));
    }
    wrong
}

/// Fails with what breaks a storage rule of AGENTS.md, Layers and Migrations.
fn storage_rule(rule: &str, wrong: &[String]) {
    assert!(
        wrong.is_empty(),
        "AGENTS.md, Layers and Migrations, {rule}: {wrong:#?}"
    );
}

#[test]
fn arch_store_ports_are_async_and_never_blocked_on() {
    crate::workspace();
    let mut wrong = ports_not_async(&root());
    wrong.extend(blocking_calls(&root()));
    storage_rule(
        "the store ports return boxed futures, nothing blocks on one",
        &wrong,
    );
}

#[test]
fn arch_no_background_task() {
    crate::workspace();
    storage_rule(
        "LS-EVT-1, expiry on use, never a timer",
        &background_work(&root()),
    );
}

#[test]
fn arch_postgres_adapter_embeds_its_migrations() {
    crate::workspace();
    storage_rule(
        "relay-postgres embeds its migrations",
        &migrations_not_embedded(&root()),
    );
}
