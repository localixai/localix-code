//! Files let go over a terminal's view, typed as other terminals type them: each path with
//! what a shell would read as something else escaped by a backslash, a space after each, so
//! a shell, an editor or an agent's prompt reads them as the paths they are. The text is
//! pasted, so a program that asked for bracketed paste knows it was not typed key by key.

use std::path::PathBuf;

/// The text the paths of the files dropped are pasted as.
pub(crate) fn typed(paths: &[PathBuf]) -> String {
    paths
        .iter()
        .map(|path| escaped(&path.to_string_lossy()) + " ")
        .collect()
}

/// `path` with each character a shell gives a meaning escaped.
pub(crate) fn escaped(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for c in path.chars() {
        if SPECIAL.contains(c) || c.is_ascii_whitespace() {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

/// What a shell reads as something other than a letter of a name.
const SPECIAL: &str = "\\'\"`$&;|<>()[]{}*?!#~";

#[cfg(test)]
#[path = "dropped_tests.rs"]
mod tests;
