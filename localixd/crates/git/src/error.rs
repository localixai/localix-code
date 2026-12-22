//! How an operation fails (err-thiserror-lib): git refused a change (the wire's
//! [`GitRefusal`], code `GIT_REFUSED`), a path is in a hidden folder, or a read failed.

use localixd_contracts::ext::git::{GitErrorKind, GitRefusal};

use crate::plan::{Answer, Exit};

/// Why an operation did not give its answer.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum GitError {
    /// Git refused, said as the wire's refusal.
    #[error("git refused ({:?}): {}", .0.kind, .0.message)]
    Refused(GitRefusal),
    /// The path is in a folder no git call reaches.
    #[error("{path} is outside what git may read")]
    Hidden {
        /// The path, as asked.
        path: String,
    },
    /// A read failed: `git status failed: …`, `git diff failed: …`.
    #[error("git {command} failed: {said}")]
    Failed {
        /// The command.
        command: &'static str,
        /// The start of what git said.
        said: String,
    },
}

impl GitError {
    /// A refusal of `kind`.
    pub(crate) fn refused(kind: GitErrorKind, message: impl Into<String>) -> Self {
        Self::Refused(GitRefusal {
            kind: kind.into(),
            message: message.into(),
            paths: None,
            output: None,
        })
    }

    /// The refusal of a run that failed otherwise: git's last words, and the end of what it
    /// said.
    pub(crate) fn failed_run(answer: &Answer) -> Self {
        Self::Refused(GitRefusal {
            kind: GitErrorKind::Failed.into(),
            message: said(answer),
            paths: None,
            output: output(answer),
        })
    }

    /// A read that failed, with the first 300 characters of what git said.
    pub(crate) fn failed(command: &'static str, answer: &Answer) -> Self {
        Self::Failed {
            command,
            said: first_chars(answer.said().trim(), 300).to_owned(),
        }
    }

    /// The refusal of a folder in no repository.
    pub(crate) fn not_a_repository() -> Self {
        Self::refused(
            GitErrorKind::NotARepository,
            "the folder is in no repository",
        )
    }
}

/// The first `count` characters of `text`.
fn first_chars(text: &str, count: usize) -> &str {
    text.char_indices()
        .nth(count)
        .map_or(text, |(at, _)| text.get(..at).unwrap_or(text))
}

/// Whether git said the folder is in no repository (`not a git repository`, any case), or in one
/// it was told not to take for one (`cannot use bare repository`, `plan.rs`'s `GUARD_ARGS`).
pub(crate) fn not_a_repository(answer: &Answer) -> bool {
    const WORDS: [&str; 2] = ["not a git repository", "cannot use bare repository"];
    WORDS.iter().any(|words| {
        (answer.err.windows(words.len()))
            .any(|window| window.eq_ignore_ascii_case(words.as_bytes()))
    })
}

/// Git's own words for a failure, its last six lines and at most 1000 characters, for a
/// refusal's message; how it ended when it said nothing.
pub(crate) fn said(answer: &Answer) -> String {
    let text = answer.said();
    let lines: Vec<&str> = text.trim().lines().collect();
    let last = lines.get(lines.len().saturating_sub(6)..).unwrap_or(&[]);
    let joined = last.join("\n");
    let kept = first_chars(&joined, 1000);
    if !kept.is_empty() {
        return kept.to_owned();
    }
    match answer.exit {
        Exit::Code(code) => format!("git exited {code}"),
        Exit::Stopped => "git was stopped".to_owned(),
    }
}

/// The most lines of what git said a refusal carries.
const OUTPUT_LINES: usize = 200;
/// The most bytes of them.
const OUTPUT_BYTES: usize = 16 * 1024;

/// The end of what git said, at most [`OUTPUT_LINES`] lines and [`OUTPUT_BYTES`] bytes, cut at a
/// line; none when it said nothing.
pub(crate) fn output(answer: &Answer) -> Option<String> {
    let text = answer.said();
    let text = text.trim_end();
    let lines: Vec<&str> = text.lines().collect();
    let mut kept = lines
        .get(lines.len().saturating_sub(OUTPUT_LINES)..)
        .unwrap_or(&[])
        .join("\n");
    while kept.len() > OUTPUT_BYTES {
        let Some(at) = kept.find('\n') else {
            kept.clear();
            break;
        };
        kept.drain(..=at);
    }
    (!kept.trim().is_empty()).then_some(kept)
}

/// Refuses as `not-a-repository` or `failed` when the run did not succeed.
pub(crate) fn check(answer: &Answer) -> Result<(), GitError> {
    if answer.exited(0) {
        Ok(())
    } else if not_a_repository(answer) {
        Err(GitError::not_a_repository())
    } else {
        Err(GitError::failed_run(answer))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn answer(exit: Exit, err: &str) -> Answer {
        Answer {
            exit,
            out: Vec::new(),
            err: err.as_bytes().to_vec(),
            cut: false,
        }
    }

    #[test]
    fn git_words_are_its_last_six_lines_or_how_it_ended() {
        let long = (1..=8).map(|n| format!("line {n}")).collect::<Vec<_>>();
        let said_long = said(&answer(Exit::Code(1), &format!("{}\n", long.join("\n"))));
        assert_eq!(said_long, long[2..].join("\n"));
        assert_eq!(said(&answer(Exit::Code(128), "  \n")), "git exited 128");
        assert_eq!(said(&answer(Exit::Stopped, "")), "git was stopped");
        let wide = "é".repeat(1200);
        assert_eq!(said(&answer(Exit::Code(1), &wide)).chars().count(), 1000);
    }

    #[test]
    fn not_a_repository_is_read_in_any_case() {
        let fatal = "fatal: Not A Git Repository (or any of the parent directories): .git";
        assert_eq!(
            check(&answer(Exit::Code(128), fatal)),
            Err(GitError::not_a_repository())
        );
        assert!(check(&answer(Exit::Code(0), fatal)).is_ok());
        let bare = "fatal: cannot use bare repository '/r' (safe.bareRepository is 'explicit')";
        assert_eq!(
            check(&answer(Exit::Code(128), bare)),
            Err(GitError::not_a_repository())
        );
        let other = check(&answer(Exit::Code(1), "error: nope"));
        assert_eq!(
            other,
            Err(GitError::Refused(GitRefusal {
                kind: GitErrorKind::Failed.into(),
                message: "error: nope".to_owned(),
                paths: None,
                output: Some("error: nope".to_owned()),
            }))
        );
    }

    #[test]
    fn the_output_is_the_last_lines_within_its_bytes_cut_at_a_line() {
        let many: Vec<String> = (1..=300).map(|n| format!("line {n}")).collect();
        let kept = output(&answer(Exit::Code(1), &many.join("\n"))).unwrap();
        assert_eq!(kept.lines().count(), 200);
        assert!(kept.starts_with("line 101\n") && kept.ends_with("line 300"));
        let wide: Vec<String> = (0..100)
            .map(|n| format!("{n:03}{}", "x".repeat(400)))
            .collect();
        let kept = output(&answer(Exit::Code(1), &wide.join("\n"))).unwrap();
        assert!(kept.len() <= 16 * 1024 && kept.starts_with('0') && kept.ends_with('x'));
        assert_eq!(output(&answer(Exit::Code(1), " \n")), None);
    }
}
