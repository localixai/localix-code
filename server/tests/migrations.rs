//! The migration files of AGENTS.md, Migrations as tests, one per rule, over each Postgres
//! adapter's `migrations/` (`relay-postgres`, `session-postgres`): forward only, numbered, timeouts and the transaction,
//! concurrent indexes, constraints NOT VALID then validated, no database clock, one naming scheme,
//! and applied files never edited. Each failure names the file and the rule (LS-GATE-7).

#[path = "migrations/clock.rs"]
mod clock;
#[path = "migrations/lexer.rs"]
mod lexer;
#[path = "migrations/names.rs"]
mod names;
#[path = "migrations/rules.rs"]
mod rules;
#[path = "migrations/source.rs"]
mod source;
#[path = "migrations/sum.rs"]
mod sum;

use source::{ADAPTERS, Migration, migrations};

/// Holds `rule` over every adapter's files, each failure named with its adapter.
fn holds(rule: &str, check: impl Fn(&str, &[Migration]) -> Vec<String>) {
    let wrong: Vec<String> = ADAPTERS
        .iter()
        .flat_map(|a| {
            check(a, &migrations(a))
                .into_iter()
                .map(move |w| format!("{a}: {w}"))
        })
        .collect();
    assert!(
        wrong.is_empty(),
        "AGENTS.md, Migrations, {rule}: {wrong:#?}"
    );
}

#[test]
fn migrations_have_no_down_files() {
    holds("forward only", |a, _| rules::down_files(a));
}

#[test]
fn migrations_are_numbered_in_order() {
    holds("NNNN_<slug>.sql from 0001", |_, files| {
        rules::numbering(files)
    });
}

#[test]
fn migrations_set_lock_and_statement_timeouts() {
    holds("timeouts and the transaction", |_, files| {
        rules::timeouts(files)
    });
}

#[test]
fn migrations_build_indexes_concurrently() {
    holds("indexes", |_, files| rules::indexes(files));
}

#[test]
fn migrations_add_constraints_not_valid_then_validate() {
    holds("constraints", |_, files| rules::constraints(files));
}

#[test]
fn migrations_take_no_time_from_the_database() {
    holds("time", clock::database_time);
}

#[test]
fn migrations_follow_the_naming_scheme() {
    holds("names of objects", |_, files| names::naming(files));
}

#[test]
fn migrations_applied_are_never_edited() {
    holds("applied files never change", sum::applied_never_edited);
}
