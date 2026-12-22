//! Patches made up of any adds, deletes and moves, stopped at any step (V1).

use std::collections::BTreeMap;
use std::fmt::Write as _;

use proptest::prelude::*;

use super::{assert_names_changes, on, patched};
use crate::rig::{Fate, Machine};

/// The paths a made-up patch works on, the first three there before it; the last two need the names
/// of the first two for folders.
const PLACES: [&str; 6] = ["a", "b", "c", "d", "a/deep/x", "b/x"];

/// A patch of these hunks (its kind, the file it is about, where a move goes), those that no
/// machine would take left out; with the files it leaves.
fn made_up(hunks: &[(u8, usize, usize)]) -> (String, BTreeMap<String, String>) {
    let mut files: BTreeMap<&str, String> = BTreeMap::new();
    for place in &PLACES[..3] {
        files.insert(place, format!("text of {place}\n"));
    }
    let mut patch = String::new();
    for (number, &(kind, about, to)) in hunks.iter().enumerate() {
        let (about, to) = (PLACES[about], PLACES[to]);
        match (kind, files.contains_key(about)) {
            (0, false) => {
                files.insert(about, format!("added {number}\n"));
                writeln!(patch, "*** Add File: {about}\n+added {number}").unwrap();
            }
            (1, true) => {
                files.remove(about);
                writeln!(patch, "*** Delete File: {about}").unwrap();
            }
            (2, true) if !files.contains_key(to) => {
                let text = files.remove(about).unwrap();
                files.insert(to, text);
                writeln!(patch, "*** Update File: {about}\n*** Move to: {to}").unwrap();
            }
            _ => {}
        }
    }
    let files = files
        .into_iter()
        .map(|(place, text)| (format!("/w/{place}"), text));
    (patch, files.collect())
}

proptest! {
    #![proptest_config(ProptestConfig {
        cases: 4000,
        rng_seed: proptest::test_runner::RngSeed::Fixed(0x5eed_9a7c),
        ..ProptestConfig::default()
    })]

    /// Any adds, deletes and moves among a few names, in any order, stopped at any step in any
    /// way: every text the patch keeps is somewhere, and each change is named.
    #[test]
    fn no_patch_loses_a_text_it_keeps_wherever_it_stops(
        hunks in prop::collection::vec((0..3_u8, 0..PLACES.len(), 0..PLACES.len()), 1..9),
        fate in prop::sample::select(vec![Fate::Refused, Fate::Late, Fate::LostBefore, Fate::LostAfter]),
        step in 0..60_usize,
        once: bool,
    ) {
        let (patch, after) = made_up(&hunks);
        prop_assume!(!patch.is_empty());
        let before = [
            ("/w/a", "text of a\n"), ("/w/b", "text of b\n"), ("/w/c", "text of c\n"),
        ];
        let runtime = tokio::runtime::Builder::new_current_thread().enable_time().build().unwrap();
        let judge = move |at: usize, _: &str, _: &str| {
            if at == step || (at > step && !once) { fate } else { Fate::Done }
        };
        let machine = Machine::unix(&before, Box::new(judge));
        let (said, failed, machine) = runtime.block_on(on(machine, &patch));
        let files = machine.files;
        let case = format!("{fate:?} at {step}, once: {once}, of\n{patch}\nsaid: {said}\n");
        for text in after.values().filter(|text| text.starts_with("text of")) {
            prop_assert!(files.values().any(|held| held == text), "{text} is nowhere\n{case}");
        }
        // A moved text has its own file's access at every moment, its spare too.
        for (text, access) in &machine.held {
            let own = text.strip_prefix("text of ").is_none_or(|of| access == &format!("/w/{}", of.trim()));
            prop_assert!(own, "{text:?} was held with the access of {access}\n{case}");
        }
        // Only a call that changes a file casts doubt on it: a late one is made by the next.
        for (path, text) in before {
            let doubted = said.contains(&format!("Whether `{}` was changed", path.trim_start_matches("/w/")));
            // One the patch leaves with the text it had is the same however late it is written.
            let kept = after.get(path).is_some_and(|then| then == text);
            let same = !kept && files.get(path).is_some_and(|now| now == text);
            prop_assert!(!(fate == Fate::Late && doubted && same), "{path} is as it was\n{case}");
        }
        if failed {
            assert_names_changes(&said, &before, &files, &case);
        }
        // Without a failure the patch is what it says, but a name cannot be a file and a folder.
        let both = |file, inside| after.contains_key(file) && after.contains_key(inside);
        if !both("/w/a", "/w/a/deep/x") && !both("/w/b", "/w/b/x") {
            let whole = |_: usize, _: &str, _: &str| Fate::Done;
            let (said, failed, files) = runtime.block_on(patched(&before, &patch, whole));
            prop_assert!(!failed, "{patch}\n{said}");
            prop_assert_eq!(files, after, "{}", patch);
        }
    }
}
