//! What the code does not meet yet (LS-GATE-6): `baseline.toml` counts each rule's violations as
//! they are, and only shrinks. A count that grew, a violation it does not name and one it still
//! names after it was mended all fail; so does a baseline whose rule adds up to more than the
//! commit before allowed.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::process::Command;

/// Violations by where they are.
pub(super) type Counts = BTreeMap<String, usize>;

const HOW: &str = "Mend the code, never the baseline (LS-GATE-7). Once violations went away, take them out of \
the baseline: cargo test -p localixd --test layers structure::record -- --ignored";

fn path() -> PathBuf {
    super::super::crates_dir().join("localixd/tests/layers/structure/baseline.toml")
}

fn read(text: &str) -> BTreeMap<String, Counts> {
    toml::from_str(text).unwrap()
}

/// The baseline of the commit before: none when it had none, or outside a git checkout.
fn committed() -> Option<BTreeMap<String, Counts>> {
    let path = path();
    let out = Command::new("git")
        .arg("-C")
        .arg(path.parent()?)
        .args(["show", "HEAD:./baseline.toml"])
        .output()
        .ok()?;
    let text = String::from_utf8(out.stdout).ok()?;
    out.status.success().then(|| read(&text))
}

/// Holds `found`, what the code has of `rule`'s violations now, to the baseline.
pub(super) fn hold(rule: &str, found: &Counts) {
    let kept = read(&std::fs::read_to_string(path()).unwrap());
    let empty = Counts::new();
    let wrong = differences(kept.get(rule).unwrap_or(&empty), found);
    assert!(wrong.is_empty(), "{rule}:\n{}\n{HOW}", wrong.join("\n"));
}

fn differences(kept: &Counts, found: &Counts) -> Vec<String> {
    let grown = found.iter().filter_map(|(place, now)| {
        let was = kept.get(place).copied().unwrap_or_default();
        (*now > was).then(|| format!("  {place}: {now}, the baseline allows {was}"))
    });
    let mended = kept.iter().filter_map(|(place, was)| {
        let now = found.get(place).copied().unwrap_or_default();
        (now < *was).then(|| format!("  {place}: {now}, the baseline still says {was}"))
    });
    grown.chain(mended).collect()
}

/// The rules whose violations add up to more in `now` than in `before`.
fn raised(before: &BTreeMap<String, Counts>, now: &BTreeMap<String, Counts>) -> Vec<String> {
    let total = |of: &BTreeMap<String, Counts>, rule: &str| {
        of.get(rule)
            .map_or(0, |counts| counts.values().sum::<usize>())
    };
    (now.keys())
        .filter(|rule| before.contains_key(*rule))
        .filter_map(|rule| {
            let (was, is) = (total(before, rule), total(now, rule));
            (is > was).then(|| format!("{rule}: {is} in all, {was} at the commit before"))
        })
        .collect()
}

/// Writes the baseline from the code; refuses to raise a rule.
pub(super) fn write(found: &BTreeMap<String, Counts>) {
    if let Some(before) = committed() {
        let raised = raised(&before, found);
        assert!(raised.is_empty(), "not written, {raised:?}. {HOW}");
    }
    let text = toml::to_string(found).unwrap();
    std::fs::write(path(), text).unwrap();
}

#[test]
fn gate6_the_baseline_only_shrinks() {
    let now = read(&std::fs::read_to_string(path()).unwrap());
    let raised = committed().map_or_else(Vec::new, |before| raised(&before, &now));
    assert!(raised.is_empty(), "{raised:?}. {HOW}");
}

#[test]
fn a_violation_added_and_one_mended_are_both_told() {
    let counts = |of: &[(&str, usize)]| -> Counts {
        of.iter().map(|(at, n)| ((*at).to_owned(), *n)).collect()
    };
    let kept = counts(&[("a", 2), ("b", 1)]);
    assert_eq!(differences(&kept, &kept), Vec::<String>::new());
    assert_eq!(differences(&kept, &counts(&[("a", 3), ("b", 1)])).len(), 1);
    assert_eq!(differences(&kept, &counts(&[("a", 2)])).len(), 1);
    assert_eq!(differences(&kept, &counts(&[("a", 2), ("c", 1)])).len(), 2);

    let rule = |of: &Counts| BTreeMap::from([("rule".to_owned(), of.clone())]);
    let moved = counts(&[("a", 1), ("c", 2)]);
    assert!(
        raised(&rule(&kept), &rule(&moved)).is_empty(),
        "a file split"
    );
    assert_eq!(raised(&rule(&kept), &rule(&counts(&[("a", 4)]))).len(), 1);
}
