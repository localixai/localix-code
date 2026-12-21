//! The fuzz target's seeds, run on stable with its property (V5): every seed in
//! `fuzz/corpus/files_paths` holds, so the corpus a fuzzing run starts from stays meaningful as
//! the code changes. The property is the target's (`fuzz/fuzz_targets/files_paths.rs`), each
//! assertion the same.

use std::path::{Path, PathBuf};

use localixd_contracts::ext::files::SEARCH_FILES;
use localixd_files::listing::from_git;
use localixd_files::paths::{inside, joined, relative};
use localixd_files::rank::rank;

fn seeds(target: &str) -> Vec<Vec<u8>> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../fuzz/corpus")
        .join(target);
    let mut found: Vec<PathBuf> = std::fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .collect();
    found.sort();
    let seeds: Vec<Vec<u8>> = found
        .iter()
        .map(|path| std::fs::read(path).unwrap())
        .collect();
    assert!(seeds.len() >= 3, "{target}: {} seeds", seeds.len());
    seeds
}

#[test]
fn every_paths_seed_joins_inside_its_root_and_ranks_within_its_limit() {
    let root = Path::new("/work/root");
    for data in seeds("files_paths") {
        let text = String::from_utf8_lossy(&data);
        let (first, rest) = text.split_once('\n').unwrap_or((&text, ""));
        if let Ok(path) = joined(root, first) {
            assert!(inside(&path, root));
            let said = relative(root, &path).unwrap_or_default();
            assert_eq!(joined(root, &said).ok(), Some(path));
        }
        let listed = from_git(rest.as_bytes(), data.first() == Some(&b'c'));
        assert!(listed.files.len() <= SEARCH_FILES);
        let limit = usize::from(data.last().copied().unwrap_or(0) % 32);
        assert!(rank(&listed.files, first, limit).len() <= limit);
    }
}
