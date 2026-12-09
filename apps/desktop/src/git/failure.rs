//! What Git printed when an operation failed, said as the Git view shows it: a title, Git's
//! own error line, a hint for the common cases, and the output. localixd runs git with
//! `LC_ALL=C`, so its words are the ones matched here; what localixd refuses by kind before git
//! runs (nothing staged, no remote) is said by that kind.

use super::port::{Refusal, Why};
use super::state::Failure;

/// How many of the output's last lines are kept.
const KEPT: usize = 200;

/// A case Git's words say, with its title (none: the operation's own) and hint.
struct Case {
    /// Any of these in the output.
    says: &'static [&'static str],
    title: Option<&'static str>,
    hint: &'static str,
}

/// How a person who never told git who they are does so.
const IDENTITY: &str = "Set your name and email once in a terminal: git config --global user.name \"Your Name\" and git config --global user.email you@example.com.";

const CASES: &[Case] = &[
    Case {
        says: &["nothing to commit", "no changes added to commit"],
        title: Some("Nothing to commit"),
        hint: "Stage changes first.",
    },
    Case {
        says: &["empty commit message"],
        title: None,
        hint: "Write a message, then commit.",
    },
    Case {
        says: &[
            "Please tell me who you are",
            "unable to auto-detect email address",
            "empty ident name",
        ],
        title: None,
        hint: IDENTITY,
    },
    Case {
        says: &[
            "CONFLICT (",
            "Automatic merge failed",
            "fix conflicts",
            "needs merge",
        ],
        title: Some("Merge conflicts"),
        hint: "Resolve the conflicts, stage the files, then commit.",
    },
    Case {
        says: &["[rejected]", "non-fast-forward", "(fetch first)"],
        title: Some("Push rejected"),
        hint: "Pull first, then push.",
    },
    Case {
        says: &["has no upstream branch", "no tracking information"],
        title: Some("No upstream branch"),
        hint: "Push to publish the branch first.",
    },
    Case {
        says: &[
            "could not read Username",
            "could not read Password",
            "terminal prompts disabled",
            "Authentication failed",
            "Permission denied (publickey",
            "Host key verification failed",
        ],
        title: None,
        hint: "Git needs credentials. Run the command once in a terminal.",
    },
    Case {
        says: &["not a git repository"],
        title: Some("Not a Git repository"),
        hint: "Initialize a repository first.",
    },
    Case {
        says: &["reconcile divergent branches"],
        title: None,
        hint: "The branches went apart. Set pull.rebase, or pull once in a terminal.",
    },
    Case {
        says: &["would be overwritten by"],
        title: None,
        hint: "Commit or stash your changes first.",
    },
    Case {
        says: &["index.lock': File exists"],
        title: None,
        hint: "Another Git process is at work in this repository. Wait for it, then try again.",
    },
];

/// What operation `what` (`Commit`, `Push`) failing with `said` (its errors, then its output)
/// is told as.
pub(super) fn failure(what: &str, said: &str) -> Failure {
    let line = error_line(said);
    let case = CASES
        .iter()
        .find(|case| case.says.iter().any(|words| said.contains(words)));
    let (title, hint) = match case {
        Some(case) => (
            case.title
                .map_or_else(|| format!("{what} failed"), Into::into),
            Some(case.hint.to_string()),
        ),
        // A hook says why in its own words, with no `error:` of Git's.
        None if what == "Commit" && line.is_none() && !said.trim().is_empty() => {
            ("A hook stopped the commit".into(), None)
        }
        None => (format!("{what} failed"), None),
    };
    let line = line
        .or_else(|| {
            said.lines()
                .rev()
                .map(str::trim)
                .find(|line| !line.is_empty())
        })
        .unwrap_or("Git said nothing.");
    Failure {
        title,
        line: line.to_string(),
        output: last_lines(said, KEPT),
        hint,
    }
}

/// What operation `what` refused by localixd is told as: git's own words through the cases
/// above when git ran, else the refusal's kind.
pub(super) fn refused(what: &str, refusal: &Refusal) -> Failure {
    let known = |title: Option<&str>, hint: Option<&str>| Failure {
        title: title.map_or_else(|| format!("{what} failed"), Into::into),
        line: refusal.message.clone(),
        output: String::new(),
        hint: hint.map(Into::into),
    };
    match (refusal.why, refusal.output.as_deref()) {
        (_, Some(output)) if !output.trim().is_empty() => failure(what, output),
        (Why::NothingStaged, _) => known(Some("Nothing to commit"), Some("Stage changes first.")),
        (Why::NotARepository, _) => known(
            Some("Not a Git repository"),
            Some("Initialize a repository first."),
        ),
        (Why::NoGit, _) => known(Some("Git is not installed."), None),
        (Why::WouldOverwrite, _) => known(None, Some("Commit or stash your changes first.")),
        (Why::NoRemote, _) => known(None, Some("Add a remote in a terminal first.")),
        (Why::Unreached, _) => known(None, Some("Start localixd, then try again.")),
        (Why::NoIdentity, _) => known(None, Some(IDENTITY)),
        (Why::UnknownBranch | Why::Stale | Why::NoCommit | Why::Failed | Why::Other, _) => {
            failure(what, &refusal.message)
        }
    }
}

/// Git's last `error:` or `fatal:` line, or the line of a case it names (`nothing to commit`).
fn error_line(said: &str) -> Option<&str> {
    let lines = || said.lines().rev().map(str::trim);
    lines()
        .find(|line| line.starts_with("error:") || line.starts_with("fatal:"))
        .or_else(|| {
            lines().find(|line| {
                line.starts_with("nothing to commit") || line.starts_with("no changes added")
            })
        })
}

/// The last `most` lines of `said`, without the line ending after the last.
pub(super) fn last_lines(said: &str, most: usize) -> String {
    let lines: Vec<&str> = said.trim_end().lines().collect();
    let from = lines.len().saturating_sub(most);
    lines.get(from..).unwrap_or_default().join("\n")
}

#[cfg(test)]
#[path = "failure_tests.rs"]
mod tests;
