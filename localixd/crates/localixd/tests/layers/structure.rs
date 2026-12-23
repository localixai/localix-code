//! What a crate looks like inside, held as its place among the crates is: the core's modules by
//! their own table, no new cycle between the modules of any crate, no type that grows without
//! end, no new exception to a lint. What the code does not meet yet is counted in
//! `structure/baseline.toml`, which only shrinks.
//!
//! `structure/core.rs` is this repository's own. The other files are the lab's, the same in each
//! of its Rust repositories (LS-ARCH-3): a change goes to the workspace's template first.

use std::collections::BTreeSet;
use std::path::Path;
use std::process::Command;
use std::sync::OnceLock;

use super::{LAYERS, crates_dir};
use baseline::{Baseline, Counts, Rules};
use rules::Crates;

#[path = "structure/baseline.rs"]
mod baseline;
#[path = "structure/core.rs"]
mod core;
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

const CORE_MODULES: &str = "core-modules";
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
        file: crates_dir().join("localixd/tests/layers/structure/baseline.toml"),
        committed,
        record: "cargo test -p localixd --test layers structure::record -- --ignored",
    }
}

/// Every crate's sources, read once.
fn crates() -> &'static Crates {
    static READ: OnceLock<Crates> = OnceLock::new();
    READ.get_or_init(|| {
        (LAYERS.iter())
            .map(|(dir, _)| {
                let src = crates_dir().join(dir).join("src");
                ((*dir).to_owned(), source::read(&src))
            })
            .collect()
    })
}

/// What the core's files name that their module's row does not let them, by file.
fn core_modules() -> Counts {
    let mut found = Counts::new();
    for taken in &crates()["core"].taken {
        let may = (core::MODULES.iter())
            .find(|(module, _)| *module == taken.from)
            .is_some_and(|(_, may)| may.name(&taken.to));
        if !may && !core::TOLD.contains(&taken.name.as_str()) {
            let place = format!("{} -> {}::{}", taken.file, taken.to, taken.name);
            *found.entry(place).or_default() += 1;
        }
    }
    found
}

/// The cycles of every crate but the core, whose modules have their table.
fn cycles() -> Counts {
    rules::cycles(crates().iter().filter(|(name, _)| *name != "core"))
}

#[test]
fn arch1_every_module_of_the_core_has_its_row() {
    let rows: BTreeSet<String> = (core::MODULES.iter())
        .map(|(module, _)| (*module).to_owned())
        .collect();
    assert_eq!(crates()["core"].modules, rows, "structure/core.rs, MODULES");
}

#[test]
fn arch4_a_module_of_the_core_names_only_what_its_row_lets_it() {
    baseline().hold(CORE_MODULES, &core_modules());
}

#[test]
fn arch3_no_new_cycle_between_the_modules_of_a_crate() {
    baseline().hold(CYCLES, &cycles());
}

#[test]
fn repo2_no_type_has_too_many_methods() {
    baseline().hold(METHODS, &rules::methods(crates()));
}

#[test]
fn gate5_no_new_exception_to_a_lint() {
    baseline().hold(EXCEPTIONS, &rules::set_aside(crates()));
}

#[test]
fn gate6_the_baseline_only_shrinks() {
    baseline().only_shrinks();
}

/// Not a check: writes the baseline from the code, once violations went away.
#[test]
#[ignore = "writes structure/baseline.toml"]
fn record() {
    baseline().write(&Rules::from([
        (CORE_MODULES.to_owned(), core_modules()),
        (CYCLES.to_owned(), cycles()),
        (METHODS.to_owned(), rules::methods(crates())),
        (EXCEPTIONS.to_owned(), rules::set_aside(crates())),
    ]));
}
