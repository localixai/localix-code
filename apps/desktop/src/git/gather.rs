//! What a chat attaches of a project's Git, read as its message goes: the uncommitted changes
//! (the work tree against HEAD, and the untracked files by name; or what is staged, the index
//! against HEAD) and one commit (its header,
//! what it touched and its patch). Each at most [`MOST`] bytes, cut at a line with a note at
//! its end. Git runs on the caller's thread, which is never the window's.

use std::fmt::Write as _;
use std::path::Path;

use super::log::is_named;
use super::run::Git;

/// The most a gathered text holds, in bytes.
pub(crate) const MOST: usize = 200 * 1024;
/// The tree with nothing in it: what a repository with no commit yet is compared with.
const EMPTY_TREE: &str = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/// The project's uncommitted changes as one text (`staged`: only what is staged), and whether
/// it was cut.
pub(crate) fn changes(root: &Path, staged: bool) -> Result<(String, bool), String> {
    let git = found(root)?;
    let head = git.read(&["rev-parse", "--verify", "--quiet", "HEAD"]);
    let base = if head.is_ok_and(|ran| ran.ok) {
        "HEAD"
    } else {
        EMPTY_TREE
    };
    // The work tree against `base`, or (`--cached`) the index against it.
    let against: &[&str] = if staged { &["--cached", base] } else { &[base] };
    let args = [
        &["diff", "--no-color", "--no-ext-diff"],
        against,
        &["--", "."],
    ]
    .concat();
    let diff = said(&git, &args)?;
    if staged {
        return Ok(cut(changes_text(&diff, &[]), MOST));
    }
    let untracked = said(
        &git,
        &[
            "ls-files",
            "--others",
            "--exclude-standard",
            "-z",
            "--",
            ".",
        ],
    )?;
    let names: Vec<&str> = untracked
        .split('\0')
        .filter(|name| !name.is_empty())
        .collect();
    Ok(cut(changes_text(&diff, &names), MOST))
}

/// Commit `sha` as `git show` tells it with what it touched, and whether it was cut.
pub(crate) fn commit(root: &Path, sha: &str) -> Result<(String, bool), String> {
    if !is_named(sha) {
        return Err(format!("{sha:?} names no commit"));
    }
    let git = found(root)?;
    let args = [
        "show",
        "--no-color",
        "--no-ext-diff",
        "--stat",
        "--patch",
        sha,
        "--",
    ];
    Ok(cut(said(&git, &args)?, MOST))
}

fn found(root: &Path) -> Result<Git, String> {
    Git::find(root).ok_or_else(|| "Git is not installed where the login shell looks".to_string())
}

/// What `git <args>` printed, or why it did not.
fn said(git: &Git, args: &[&str]) -> Result<String, String> {
    let ran = git.read(args)?;
    if ran.ok {
        Ok(ran.out)
    } else {
        Err(ran.err.trim().to_string())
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
