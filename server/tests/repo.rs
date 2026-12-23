//! The architecture of AGENTS.md, Layers, as tests, over every crate of the workspace:
//! the crate map, inward dependencies, the pure layers, the lint policy, file sizes and headers.
//! Every rule first requires the crate map to be in place, so an empty or template workspace
//! fails them all. Each failure names the file and the rule to fix, never this test (LS-GATE-7).

#[path = "repo/files.rs"]
mod files;
#[path = "repo/lints.rs"]
mod lints;
#[path = "repo/map.rs"]
mod map;
#[path = "repo/ports.rs"]
mod ports;
#[path = "repo/storage.rs"]
mod storage;
#[path = "repo/structure.rs"]
mod structure;
#[path = "repo/workspace.rs"]
mod workspace;

use files::{code, name, read, root, rust_files, sources};
use map::{IMPURE_WORDS, IO_CRATES, Layer, NEW_CRATES};
use workspace::Workspace;

/// LS-REPO-1: the most lines of working code (not blank, not a comment) a file may hold.
const MAX_FILE_LINES: usize = 300;

/// The workspace with the crate map in place (all but `NEW_CRATES`), or the test fails.
fn workspace() -> Workspace {
    workspace::checked(&root(), NEW_CRATES)
}

fn pure_members(ws: &Workspace) -> Vec<&workspace::Member> {
    ws.layered()
        .into_iter()
        .filter(|(_, layer, _)| layer.is_pure())
        .map(|(m, _, _)| m)
        .collect()
}

#[test]
fn arch_members_are_the_crate_map() {
    let ws = workspace();
    let wrong = ws.map_differences();
    assert!(
        wrong.is_empty(),
        "LS-ARCH-1, the crate map of AGENTS.md, Layers is not in place: {wrong:#?}"
    );
}

#[test]
fn arch_no_seed_remains() {
    let ws = workspace();
    let mut manifests: Vec<_> = ws
        .members
        .iter()
        .map(|m| m.dir.join("Cargo.toml"))
        .collect();
    manifests.push(ws.root.join("Cargo.toml"));
    manifests.push(ws.root.join("scripts/check"));
    let named: Vec<String> = manifests
        .iter()
        .filter(|p| read(p).contains("seed"))
        .map(|p| name(p))
        .collect();
    assert!(
        named.is_empty(),
        "the template's `seed` is still named in: {named:#?}"
    );
}

#[test]
fn arch_crates_depend_only_inward() {
    let ws = workspace();
    let wrong: Vec<String> = ws
        .layered()
        .into_iter()
        .flat_map(|(m, _, allowed)| {
            ws.workspace_deps(m)
                .into_iter()
                .filter(|d| !allowed.contains(&d.as_str()))
                .map(|d| format!("{} depends on {d}", m.name))
                .collect::<Vec<_>>()
        })
        .collect();
    assert!(
        wrong.is_empty(),
        "LS-ARCH-2, inward only (map.rs CRATES): {wrong:#?}"
    );
}

#[test]
fn arch_contexts_stay_apart() {
    let ws = workspace();
    let wrong: Vec<String> = ws
        .members
        .iter()
        .filter_map(|m| map::context(&m.name).map(|c| (m, c)))
        .flat_map(|(m, own)| {
            ws.workspace_deps(m)
                .into_iter()
                .filter(|d| map::context(d).is_some_and(|c| c != own))
                .map(|d| format!("{} depends on {d}", m.name))
                .collect::<Vec<_>>()
        })
        .collect();
    assert!(
        wrong.is_empty(),
        "LS-ARCH-4, a context names no other context's crate: {wrong:#?}"
    );
}

#[test]
fn arch_pure_crates_reach_no_io_or_crypto_crate() {
    let ws = workspace();
    let wrong: Vec<String> = pure_members(&ws)
        .into_iter()
        .flat_map(|m| ws.reach(m))
        .filter(|(dep, _)| IO_CRATES.contains(&dep.as_str()))
        .map(|(_, path)| path)
        .collect();
    assert!(
        wrong.is_empty(),
        "LS-CORE-1, core, application and protocol do no I/O and no crypto; take it through a \
         port: {wrong:#?}"
    );
}

#[test]
fn arch_core_crates_are_no_std() {
    let ws = workspace();
    let wrong: Vec<String> = ws
        .layered()
        .into_iter()
        .filter(|(_, layer, _)| *layer == Layer::Core)
        .map(|(m, _, _)| m.dir.join("src/lib.rs"))
        .filter(|lib| !code(&read(lib)).any(|l| l == "#![no_std]"))
        .map(|lib| name(&lib))
        .collect();
    assert!(
        wrong.is_empty(),
        "the core is `#![no_std]` (+ alloc): {wrong:#?}"
    );
}

#[test]
fn arch_pure_sources_name_no_clock_randomness_or_io() {
    let ws = workspace();
    let mut found = Vec::new();
    for m in pure_members(&ws) {
        for p in rust_files(&m.dir.join("src")) {
            let text = read(&p);
            let words = IMPURE_WORDS
                .iter()
                .filter(|w| code(&text).any(|l| l.contains(**w)));
            found.extend(words.map(|w| format!("{}: {w}", name(&p))));
        }
    }
    assert!(
        found.is_empty(),
        "LS-CORE-1, LS-CORE-3, LS-CORE-6, time, randomness and ids come through ports: {found:#?}"
    );
}

#[test]
fn arch_every_crate_takes_the_workspace_lints() {
    let ws = workspace();
    let mut wrong: Vec<String> = ws
        .members
        .iter()
        .map(|m| m.dir.join("Cargo.toml"))
        .filter(|p| !lints::table(p).is_ok_and(|t| lints::takes_workspace_lints(&t)))
        .map(|p| format!("{}: no `[lints] workspace = true`", name(&p)))
        .collect();
    for p in sources() {
        let text = read(&p);
        let aside = code(&text).filter(|l| lints::sets_lints_aside(l));
        wrong.extend(aside.map(|l| format!("{}: {l}", name(&p))));
    }
    assert!(
        wrong.is_empty(),
        "LS-RS-1, LS-GATE-5, every crate takes the workspace lints; an exception is \
         `#[expect(lint, reason)]` on one item: {wrong:#?}"
    );
}

#[test]
fn arch_workspace_lints_are_at_least_the_template() {
    let ws = workspace();
    let manifest = lints::table(&ws.root.join("Cargo.toml")).unwrap_or_else(|e| panic!("{e}"));
    let mut wrong = lints::weaker(&manifest, "rust", lints::RUST_LINTS);
    wrong.extend(lints::weaker(&manifest, "clippy", lints::CLIPPY_LINTS));
    if !lints::unsafe_forbidden(&manifest) {
        wrong.push("rust::unsafe_code is not forbid".to_owned());
    }
    assert!(
        wrong.is_empty(),
        "LS-GATE-5, Cargo.toml [workspace.lints]: {wrong:#?}"
    );
}

#[test]
fn arch_clippy_config_holds_the_thresholds() {
    let ws = workspace();
    let config = lints::table(&ws.root.join("clippy.toml")).unwrap_or_else(|e| panic!("{e}"));
    let mut wrong = lints::clippy_config(&config);
    wrong.extend(lints::loosening_files(&ws.root));
    assert!(
        wrong.is_empty(),
        "LS-RS-2, LS-REPO-2, clippy.toml: {wrong:#?}"
    );
}

#[test]
fn arch_files_are_small() {
    workspace();
    let over: Vec<String> = sources()
        .into_iter()
        .filter_map(|p| {
            let n = code(&read(&p)).count();
            (n > MAX_FILE_LINES).then(|| format!("{}: {n} lines", name(&p)))
        })
        .collect();
    assert!(
        over.is_empty(),
        "LS-REPO-1, over {MAX_FILE_LINES} lines: {over:#?}"
    );
}

#[test]
fn arch_every_file_says_what_it_is() {
    workspace();
    let bare: Vec<String> = sources()
        .into_iter()
        .filter(|p| !read(p).starts_with("//!"))
        .map(|p| name(&p))
        .collect();
    assert!(
        bare.is_empty(),
        "LS-DOC-3, a file opens with `//!` saying what it is: {bare:#?}"
    );
}

#[test]
fn arch_english_only() {
    workspace();
    let other: Vec<String> = sources()
        .into_iter()
        .filter(|p| {
            read(p)
                .chars()
                .any(|c| ('\u{400}'..='\u{4ff}').contains(&c))
        })
        .map(|p| name(&p))
        .collect();
    assert!(
        other.is_empty(),
        "LS-DOC-7, code and comments are in English: {other:#?}"
    );
}

#[test]
fn arch_unit_tests_sit_beside_their_file() {
    workspace();
    let loose: Vec<String> = sources()
        .into_iter()
        .filter(|p| p.to_string_lossy().ends_with("_tests.rs") && !files::wired_by_path(p))
        .map(|p| name(&p))
        .collect();
    assert!(
        loose.is_empty(),
        "LS-REPO-3, x_tests.rs is wired from x.rs by #[path]: {loose:#?}"
    );
}

#[test]
fn arch_no_grab_bag_modules() {
    workspace();
    let words = ["utils", "util", "common", "helpers", "misc"];
    let bad: Vec<String> = sources()
        .into_iter()
        .filter(|p| {
            p.iter()
                .any(|part| words.contains(&part.to_string_lossy().trim_end_matches(".rs")))
        })
        .map(|p| name(&p))
        .collect();
    assert!(
        bad.is_empty(),
        "LS-ARCH-6, name a module for what it is: {bad:#?}"
    );
}

#[test]
fn arch_no_test_switched_off_without_a_reason() {
    workspace();
    let off: Vec<String> = sources()
        .into_iter()
        .filter(|p| code(&read(p)).any(|l| l == "#[ignore]"))
        .map(|p| name(&p))
        .collect();
    assert!(
        off.is_empty(),
        "LS-EVID-8, `#[ignore = \"why\"]`, never a bare `#[ignore]`: {off:#?}"
    );
}
