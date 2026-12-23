//! What a crate looks like inside, held as its place among the crates is: the core's modules by
//! their own table, no new cycle between the modules of any crate, no type that grows without
//! end, no new exception to a lint. What the code does not meet yet is counted in `structure/baseline.toml`, which only
//! shrinks.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::OnceLock;

use super::{LAYERS, crates_dir};
use baseline::Counts;
use source::Source;

#[path = "structure/baseline.rs"]
mod baseline;
#[path = "structure/core.rs"]
mod core;
#[path = "structure/exceptions.rs"]
mod exceptions;
#[path = "structure/reader.rs"]
mod reader;
#[path = "structure/source.rs"]
mod source;

/// How many methods a type may have over all its `impl`s: past it, it holds more than one thing
/// and is split by what each part owns, not over more files.
const MOST_METHODS: usize = 40;

const CORE_MODULES: &str = "core-modules";
const CYCLES: &str = "cycles";
const METHODS: &str = "methods";
const EXCEPTIONS: &str = "exceptions";

/// Every crate's sources, read once.
fn crates() -> &'static BTreeMap<&'static str, Source> {
    static READ: OnceLock<BTreeMap<&str, Source>> = OnceLock::new();
    READ.get_or_init(|| {
        (LAYERS.iter())
            .map(|(dir, _)| (*dir, source::read(&crates_dir().join(dir).join("src"))))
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
            *found
                .entry(format!("{} -> {}::{}", taken.file, taken.to, taken.name))
                .or_default() += 1;
        }
    }
    found
}

/// The dependencies between modules that lie on a cycle, by crate and pair. The core's are its
/// table's.
fn cycles() -> Counts {
    let mut found = Counts::new();
    for (dir, source) in crates().iter().filter(|(dir, _)| **dir != "core") {
        let edges: BTreeSet<(&str, &str)> = (source.taken.iter())
            .map(|taken| (taken.from.as_str(), taken.to.as_str()))
            .collect();
        for (from, to) in &edges {
            if reaches(&edges, to, from) {
                found.insert(format!("{dir}: {from} -> {to}"), 1);
            }
        }
    }
    found
}

/// Whether a walk along `edges` leads from `from` to `to`.
fn reaches(edges: &BTreeSet<(&str, &str)>, from: &str, to: &str) -> bool {
    let mut seen = BTreeSet::from([from]);
    let mut next = vec![from];
    while let Some(at) = next.pop() {
        if at == to {
            return true;
        }
        let ahead = edges.iter().filter(|(from, _)| *from == at);
        next.extend(ahead.map(|(_, to)| *to).filter(|to| seen.insert(to)));
    }
    false
}

/// The types with more than [`MOST_METHODS`].
fn methods() -> Counts {
    (crates().iter())
        .flat_map(|(dir, source)| source.methods.iter().map(move |(of, n)| (dir, of, *n)))
        .filter(|(_, _, n)| *n > MOST_METHODS)
        .map(|(dir, of, n)| (format!("{dir}: {of}"), n))
        .collect()
}

/// The lints set aside in working code, by crate.
fn set_aside() -> Counts {
    (crates().iter())
        .flat_map(|(dir, source)| source.exceptions.iter().map(move |(of, n)| (dir, of, *n)))
        .map(|(dir, of, n)| (format!("{dir}: {of}"), n))
        .collect()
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
    baseline::hold(CORE_MODULES, &core_modules());
}

#[test]
fn arch3_no_new_cycle_between_the_modules_of_a_crate() {
    baseline::hold(CYCLES, &cycles());
}

#[test]
fn repo2_no_type_has_too_many_methods() {
    baseline::hold(METHODS, &methods());
}

#[test]
fn gate5_no_new_exception_to_a_lint() {
    baseline::hold(EXCEPTIONS, &set_aside());
}

/// Not a check: writes the baseline from the code, once violations went away.
#[test]
#[ignore = "writes structure/baseline.toml"]
fn record() {
    baseline::write(&BTreeMap::from([
        (CORE_MODULES.to_owned(), core_modules()),
        (CYCLES.to_owned(), cycles()),
        (METHODS.to_owned(), methods()),
        (EXCEPTIONS.to_owned(), set_aside()),
    ]));
}
