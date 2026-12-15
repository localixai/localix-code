//! The migration files of AGENTS.md, Migrations as tests, one per rule, over
//! `crates/relay-postgres/migrations`: forward only, numbered, timeouts and the transaction,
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

use source::migrations;

fn holds(rule: &str, wrong: &[String]) {
    assert!(
        wrong.is_empty(),
        "AGENTS.md, Migrations, {rule}: {wrong:#?}"
    );
}

#[test]
fn migrations_have_no_down_files() {
    holds("forward only", &rules::down_files());
}

#[test]
fn migrations_are_numbered_in_order() {
    holds(
        "NNNN_<slug>.sql from 0001",
        &rules::numbering(&migrations()),
    );
}

#[test]
fn migrations_set_lock_and_statement_timeouts() {
    holds(
        "timeouts and the transaction",
        &rules::timeouts(&migrations()),
    );
}

#[test]
fn migrations_build_indexes_concurrently() {
    holds("indexes", &rules::indexes(&migrations()));
}

#[test]
fn migrations_add_constraints_not_valid_then_validate() {
    holds("constraints", &rules::constraints(&migrations()));
}

#[test]
fn migrations_take_no_time_from_the_database() {
    holds("time", &clock::database_time(&migrations()));
}

#[test]
fn migrations_follow_the_naming_scheme() {
    holds("names of objects", &names::naming(&migrations()));
}

#[test]
fn migrations_applied_are_never_edited() {
    holds(
        "applied files never change",
        &sum::applied_never_edited(&migrations()),
    );
}
