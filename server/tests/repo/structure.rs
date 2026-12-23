//! What a crate looks like inside, held as its place among the crates is: no new cycle between
//! the modules of any crate, no type that grows without end, no new exception to a lint. What
//! the code does not meet yet is counted in `structure/baseline.toml`, which only shrinks.
//!
//! The files under `structure/` are the lab's, the same in each of its Rust repositories: a
//! change goes to the workspace's template first.

use std::path::Path;
use std::process::Command;
use std::sync::OnceLock;

use crate::files::root;
use baseline::{Baseline, Rules};
use rules::Crates;

#[path = "structure/baseline.rs"]
mod baseline;
#[path = "structure/exceptions.rs"]
mod exceptions;
#[path = "structure/names.rs"]
mod names;
#[path = "structure/reader.rs"]
mod reader;
#[path = "structure/rules.rs"]
mod rules;
#[path = "structure/source.rs"]
mod source;

const CYCLES: &str = "cycles";
const METHODS: &str = "methods";
const EXCEPTIONS: &str = "exceptions";

/// `file` as the commit before has it.
fn committed(file: &Path) -> Option<String> {
    let name = file.file_name()?.to_str()?;
    let out = Command::new("git")
        .arg("-C")
        .arg(file.parent()?)
        .args(["show", &format!("HEAD:./{name}")])
        .output()
        .ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

fn baseline() -> Baseline {
    Baseline {
        file: root().join("tests/repo/structure/baseline.toml"),
        committed,
        record: "cargo test -p server-rules --test repo structure::record -- --ignored",
    }
}

/// Every crate's sources, read once.
fn crates() -> &'static Crates {
    static READ: OnceLock<Crates> = OnceLock::new();
    READ.get_or_init(|| {
        let crates = std::fs::read_dir(root().join("crates")).unwrap();
        crates
            .map(|entry| entry.unwrap())
            .filter(|entry| entry.path().join("src").is_dir())
            .map(|entry| {
                let name = entry.file_name().to_string_lossy().into_owned();
                (name, source::read(&entry.path().join("src")))
            })
            .collect()
    })
}

#[test]
fn arch_no_new_cycle_between_the_modules_of_a_crate() {
    baseline().hold(CYCLES, &rules::cycles(crates().iter()));
}

#[test]
fn arch_no_type_has_too_many_methods() {
    baseline().hold(METHODS, &rules::methods(crates()));
}

#[test]
fn arch_no_new_exception_to_a_lint() {
    baseline().hold(EXCEPTIONS, &rules::set_aside(crates()));
}

#[test]
fn arch_the_baseline_only_shrinks() {
    baseline().only_shrinks();
}

/// Not a check: writes the baseline from the code, once violations went away.
#[test]
#[ignore = "writes structure/baseline.toml"]
fn record() {
    baseline().write(&Rules::from([
        (CYCLES.to_owned(), rules::cycles(crates().iter())),
        (METHODS.to_owned(), rules::methods(crates())),
        (EXCEPTIONS.to_owned(), rules::set_aside(crates())),
    ]));
}
