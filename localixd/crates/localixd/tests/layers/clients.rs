//! No crate names a client (D10): an application introduces itself in `initialize`, and what the
//! daemon says of one is what it said. The words of the clients there are, so a branch on one, or
//! a text that names it, cannot come back unseen. What the daemon still knows of a client is
//! listed here with why; the list only shrinks, and an entry nothing needs any more fails.

use super::{LAYERS, crates_dir, test_file, working_code};

/// What no crate's working code says of a client, in any case.
const CLIENT_WORDS: &[&str] = &[
    "localix code",
    "localix-code",
    "code.localix",
    "flowtrade",
    "vscode",
    "vs code",
    "side panel",
    "chrome",
    "chromium",
];

/// What names a client still: the file, the word, and why it is there.
const KNOWN: &[(&str, &str, &str)] = &[(
    "contracts/src/relay.rs",
    "code.localix",
    "the relay a machine links through until `[relay] url` names another",
)];

/// Each word a file's working code says, of those refused there.
fn said() -> Vec<(String, &'static str)> {
    let mut said = Vec::new();
    for (dir, _) in LAYERS {
        // Both are of the tests alone (R5): they run the product's own relay.
        if ["testkit", "conformance"].contains(dir) {
            continue;
        }
        let src = crates_dir().join(dir).join("src");
        for (path, code) in working_code(dir) {
            if test_file(&src, &path) {
                continue;
            }
            let inner = path.strip_prefix(crates_dir()).unwrap();
            let file = inner.to_string_lossy().replace('\\', "/");
            let lower = code.to_lowercase();
            said.extend(
                CLIENT_WORDS
                    .iter()
                    .filter(|word| lower.contains(**word))
                    .map(|word| (file.clone(), *word)),
            );
        }
    }
    said
}

#[test]
fn d10_no_crate_names_a_client() {
    let known = |file: &str, word: &str| KNOWN.iter().any(|(f, w, _)| *f == file && *w == word);
    let said = said();
    let new: Vec<_> = said.iter().filter(|(f, w)| !known(f, w)).collect();
    assert!(new.is_empty(), "these name a client (D10): {new:#?}");
    let gone: Vec<_> = KNOWN
        .iter()
        .filter(|(file, word, _)| !said.iter().any(|(f, w)| f == file && w == word))
        .collect();
    assert!(gone.is_empty(), "take these out of KNOWN (D10): {gone:#?}");
}
