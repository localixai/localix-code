//! The repository's files as the rules read them: every source under `crates/` and `tests/`,
//! and the working code of a file (not blank, not a comment).

use std::path::{Path, PathBuf};

/// The workspace root: the parent of this crate's folder.
pub(crate) fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..")
}

/// A file's text; an unreadable file reads as empty and fails the rule that needs its text.
pub(crate) fn read(path: &Path) -> String {
    std::fs::read_to_string(path).unwrap_or_default()
}

fn skipped(p: &Path) -> bool {
    p.file_name()
        .is_some_and(|n| n == "target" || n == ".git" || n == "node_modules")
}

/// Every file under `dir` whose name `keep` accepts, sorted; build output is skipped.
pub(crate) fn walk(dir: &Path, keep: &dyn Fn(&Path) -> bool) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&d) else {
            continue;
        };
        for p in entries.filter_map(Result::ok).map(|e| e.path()) {
            if p.is_dir() && !skipped(&p) {
                stack.push(p);
            } else if p.is_file() && keep(&p) {
                out.push(p);
            }
        }
    }
    out.sort();
    out
}

fn is_rust(p: &Path) -> bool {
    p.extension().is_some_and(|x| x == "rs")
}

/// Every Rust file of `dir`.
pub(crate) fn rust_files(dir: &Path) -> Vec<PathBuf> {
    walk(dir, &is_rust)
}

/// The Rust files of `dir` that are working code: not `*_tests.rs`.
pub(crate) fn working_files(dir: &Path) -> Vec<PathBuf> {
    rust_files(dir)
        .into_iter()
        .filter(|p| !p.to_string_lossy().ends_with("_tests.rs"))
        .collect()
}

/// Every Rust file of `crates/` and `tests/`.
pub(crate) fn sources() -> Vec<PathBuf> {
    let mut all = rust_files(&root().join("crates"));
    all.extend(rust_files(&root().join("tests")));
    all
}

/// A path relative to the root, for messages.
pub(crate) fn name(p: &Path) -> String {
    p.strip_prefix(root()).unwrap_or(p).display().to_string()
}

/// The lines of working code: not blank, not a comment.
pub(crate) fn code(text: &str) -> impl Iterator<Item = &str> {
    text.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with("//"))
}

/// Whether `x_tests.rs` is wired from `x.rs` by `#[path]`.
pub(crate) fn wired_by_path(p: &Path) -> bool {
    let file = p
        .file_name()
        .map_or_default(|n| n.to_string_lossy().into_owned());
    let owner = p.with_file_name(file.replace("_tests.rs", ".rs"));
    read(&owner).contains(&format!("#[path = \"{file}\"]"))
}
