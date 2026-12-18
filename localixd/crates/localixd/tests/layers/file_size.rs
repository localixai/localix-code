//! C2: no source file over 300 lines of working code; split by responsibility.

use std::path::{Path, PathBuf};

use super::crates_dir;

/// C2's bound: lines of working code in one file, blank lines and comments not counted.
const MOST_LINES: usize = 300;

/// Every `.rs` file under `dir`, build output (`target/`) left out.
fn rust_files(dir: &Path, found: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            if path.file_name().is_some_and(|name| name != "target") {
                rust_files(&path, found);
            }
        } else if path.extension().is_some_and(|ext| ext == "rs") {
            found.push(path);
        }
    }
}

/// The lines of working code: neither blank nor a comment.
fn working_lines(text: &str) -> usize {
    text.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with("//"))
        .count()
}

#[test]
fn c2_no_source_file_is_over_300_lines() {
    let workspace = crates_dir().join("..").canonicalize().unwrap();
    let mut files = Vec::new();
    for dir in ["crates", "benches", "fuzz"] {
        let dir = workspace.join(dir);
        if dir.is_dir() {
            rust_files(&dir, &mut files);
        }
    }
    let over: Vec<String> = files
        .iter()
        .filter_map(|path| {
            let lines = working_lines(&std::fs::read_to_string(path).unwrap());
            let shown = path.strip_prefix(&workspace).unwrap_or(path);
            (lines > MOST_LINES).then(|| format!("{}: {lines}", shown.display()))
        })
        .collect();
    assert!(files.len() > 100, "the sources were found: {}", files.len());
    assert!(
        over.is_empty(),
        "C2, split by responsibility:\n{}",
        over.join("\n")
    );
}
