//! What a chat attaches of a project's Git, read as its message goes: the uncommitted changes
//! (the work tree against HEAD, and the untracked files by name; or what is staged, the index
//! against HEAD) and one commit (its header,
//! what it touched and its patch). Each at most [`MOST`] bytes, cut at a line with a note at
//! its end. localixd is asked on the caller's thread, which is never the window's.

use std::fmt::Write as _;
use std::path::Path;

use super::log::is_named;
use super::port::{Daemon, Refusal, daemon};

/// The most a gathered text holds, in bytes.
pub(crate) const MOST: usize = 200 * 1024;

/// The project's uncommitted changes as one text (`staged`: only what is staged), and whether
/// it was cut.
pub(crate) fn changes(root: &Path, staged: bool) -> Result<(String, bool), String> {
    changes_by(&*daemon(), root, staged)
}

/// As [`changes`], asking `daemon`.
pub(crate) fn changes_by(
    daemon: &dyn Daemon,
    root: &Path,
    staged: bool,
) -> Result<(String, bool), String> {
    let said = daemon.patch(root, staged).map_err(words)?;
    let names: Vec<&str> = said.untracked.iter().map(String::as_str).collect();
    let (text, cut_here) = cut(changes_text(&said.patch, &names), MOST);
    Ok((text, cut_here || said.truncated))
}

/// Commit `sha` as git shows it with what it touched, and whether it was cut.
pub(crate) fn commit(root: &Path, sha: &str) -> Result<(String, bool), String> {
    commit_by(&*daemon(), root, sha)
}

/// As [`commit`], asking `daemon`.
pub(crate) fn commit_by(
    daemon: &dyn Daemon,
    root: &Path,
    sha: &str,
) -> Result<(String, bool), String> {
    if !is_named(sha) {
        return Err(format!("{sha:?} names no commit"));
    }
    let (shown, cut_there) = daemon.show(root, sha).map_err(words)?;
    let (text, cut_here) = cut(shown, MOST);
    Ok((text, cut_here || cut_there))
}

/// Why localixd did not say, as a chat shows it.
fn words(refusal: Refusal) -> String {
    match refusal.output {
        Some(output) if !output.trim().is_empty() => output.trim().to_string(),
        _ => refusal.message,
    }
}

/// The diff, then the untracked files a line each; a line that says so when there is neither.
pub(super) fn changes_text(diff: &str, untracked: &[&str]) -> String {
    if diff.is_empty() && untracked.is_empty() {
        return "No uncommitted changes.\n".into();
    }
    let mut text = diff.to_string();
    if !untracked.is_empty() {
        if !text.is_empty() {
            text.push('\n');
        }
        text.push_str("Untracked files:\n");
        for name in untracked {
            text.push_str(name);
            text.push('\n');
        }
    }
    text
}

/// `text` held to `most` bytes: cut after its last whole line that fits (or its last whole
/// character, when no line ends there), a line at its end saying how much was left out; and
/// whether it was cut.
pub(crate) fn cut(mut text: String, most: usize) -> (String, bool) {
    if text.len() <= most {
        return (text, false);
    }
    let mut end = most;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    let line = (text.get(..end)).and_then(|kept| kept.rfind('\n'));
    let end = line.map_or(end, |line| line + 1);
    let left = text.len() - end;
    text.truncate(end);
    if !text.ends_with('\n') {
        text.push('\n');
    }
    let _ = writeln!(text, "[Cut: {left} more bytes were left out.]");
    (text, true)
}

#[cfg(test)]
#[path = "gather_tests.rs"]
mod tests;
