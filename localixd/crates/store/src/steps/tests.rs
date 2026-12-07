//! The steps are append-only and immutable (AGENTS.md M1, M2): `migrations.lock` holds the
//! SHA-256 of the baseline and of every step's text, and these tests fail when a recorded entry
//! changes or goes, or a step is added without its line.

use std::fmt::Write as _;

use sha2::{Digest, Sha256};

use super::*;

const LOCK: &str = include_str!("../../migrations.lock");

fn sha256(text: &str) -> String {
    Sha256::digest(text.as_bytes())
        .iter()
        .fold(String::with_capacity(64), |mut hex, byte| {
            write!(hex, "{byte:02x}").unwrap();
            hex
        })
}

/// The baseline and every step, as `migrations.lock` writes them.
fn computed() -> Vec<(u32, String)> {
    std::iter::once((BASELINE_VERSION, sha256(BASELINE)))
        .chain(STEPS.iter().map(|step| (step.version, sha256(step.sql))))
        .collect()
}

fn locked() -> Vec<(u32, String)> {
    LOCK.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .map(|line| {
            let (version, hash) = line.split_once(' ').unwrap();
            (version.parse().unwrap(), hash.to_owned())
        })
        .collect()
}

#[test]
fn no_released_step_changed_or_went() {
    let computed = computed();
    for (at, (version, hash)) in locked().iter().enumerate() {
        let Some((now, now_hash)) = computed.get(at) else {
            panic!("step {version} is in migrations.lock but was removed: a step is never removed");
        };
        assert_eq!(
            now, version,
            "the steps are out of the lock's order at {version}"
        );
        assert_eq!(
            now_hash, hash,
            "step {version} changed: a released step is never edited; put it right with a new step"
        );
    }
}

#[test]
fn every_step_has_its_line_in_the_lock() {
    let locked = locked().len();
    let missing: Vec<String> = computed()
        .iter()
        .skip(locked)
        .map(|(version, hash)| format!("{version} {hash}"))
        .collect();
    assert!(
        missing.is_empty(),
        "append to crates/store/migrations.lock:\n{}",
        missing.join("\n")
    );
}

#[test]
fn the_steps_are_one_version_apart_from_the_baseline() {
    let versions: Vec<u32> = STEPS.iter().map(|step| step.version).collect();
    let expected: Vec<u32> = (BASELINE_VERSION + 1..=LATEST).collect();
    assert_eq!(versions, expected);
}

#[test]
fn a_step_sets_no_version_of_its_own() {
    for step in STEPS {
        assert!(
            !step.sql.contains("user_version"),
            "step {}: the runner sets the version, in the step's transaction",
            step.version
        );
    }
}
