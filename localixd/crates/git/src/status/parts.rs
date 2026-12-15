//! The parts of a status, each its own operation. A part that reads files first asks where the
//! folder is in its repository, so it needs nothing from another part.

use localixd_contracts::ext::git::{GIT_FILES, GitLines, GitOperation, GitStatusResult};
use localixd_contracts::wire::Open;

use std::collections::BTreeMap;

use super::joined::{Ignores, Pushed, outside, relative, result};
use crate::counts::{UNDER_WAY, operation, parse_numstat, push_remote};
use crate::error::{GitError, not_a_repository};
use crate::hide::{Hide, InRepository, in_repository, pathspecs};
use crate::plan::{Answer, Op, Plan, Step};
use crate::porcelain::parse_status;

/// Where the folder is in its repository.
#[derive(Debug, Clone)]
pub(crate) struct Located {
    /// The folder's path from the top, `/`-ended (`app/`), or empty at the top.
    prefix: String,
    hidden: Option<InRepository>,
}

/// The first run of a part that reads files: the repository's top and the folder's place in it.
fn locate(root: &str) -> Plan {
    Plan::new(root, ["rev-parse", "--show-toplevel", "--show-prefix"])
}

/// Where `answer` puts the folder; `None` when git did not say.
fn located(hide: &Hide, answer: &Answer) -> Option<Located> {
    if !answer.exited(0) {
        return None;
    }
    let text = answer.text();
    let mut lines = text.lines();
    let top = lines.next().unwrap_or_default().trim().to_owned();
    let prefix = lines.next().unwrap_or_default().trim().to_owned();
    let hidden = in_repository(hide, &top);
    Some(Located { prefix, hidden })
}

/// `args -- .` under the folder, every hidden folder left out.
fn here(root: &str, at: &Located, args: &[&str]) -> Plan {
    let (specs, reading) = pathspecs(at.hidden.as_ref(), ["."]);
    let mut owned: Vec<String> = args.iter().map(|arg| (*arg).to_owned()).collect();
    owned.push("--".to_owned());
    owned.extend(specs);
    Plan::owned(root, owned).reading(reading)
}

/// The files under the folder and the branch; `repository: false` when it is in none.
#[derive(Debug, Clone)]
pub struct Files {
    root: String,
    hide: Hide,
    /// Where the folder is, once git said: the status is then asked.
    at: Option<Located>,
}

impl Files {
    pub(super) fn start(root: &str, hide: &Hide) -> Step<Self> {
        let files = Self {
            root: root.to_owned(),
            hide: hide.clone(),
            at: None,
        };
        Step::Run(locate(root), files)
    }

    /// The files under the folder git said, their paths made the folder's.
    fn said(&self, at: &Located, answer: &Answer) -> GitStatusResult {
        let top = at.hidden.as_ref().map(|hidden| hidden.top.clone());
        let parsed = parse_status(&answer.out, GIT_FILES, |file| {
            file.path.starts_with(&at.prefix)
                && top.as_deref().is_none_or(|top| {
                    !self.hide.covers(top, &file.path)
                        && (file.from.as_deref()).is_none_or(|from| !self.hide.covers(top, from))
                })
        });
        let mut said = result(parsed, answer.cut);
        for file in &mut said.files {
            relative(file, &at.prefix);
        }
        said
    }
}

impl Op for Files {
    type Output = GitStatusResult;

    fn ran(self, answer: Answer) -> Step<Self> {
        match &self.at {
            None if !answer.exited(0) && not_a_repository(&answer) => Step::Done(Ok(outside())),
            None => match located(&self.hide, &answer) {
                None => Step::Done(Err(GitError::failed("status", &answer))),
                Some(at) => {
                    let status = [
                        "status",
                        "--porcelain=v2",
                        "-z",
                        "--branch",
                        "--untracked-files=all",
                    ];
                    let plan = here(&self.root, &at, &status);
                    Step::Run(
                        plan,
                        Self {
                            at: Some(at),
                            ..self
                        },
                    )
                }
            },
            Some(_) if !answer.exited(0) => Step::Done(Err(GitError::failed("status", &answer))),
            Some(at) => Step::Done(Ok(self.said(at, &answer))),
        }
    }
}

/// The lines added and removed of each file under the folder, staged or not; none when git
/// does not say.
#[derive(Debug, Clone)]
pub struct Counts {
    root: String,
    hide: Hide,
    staged: bool,
    asked: bool,
}

impl Counts {
    pub(super) fn start(root: &str, hide: &Hide, staged: bool) -> Step<Self> {
        let counts = Self {
            root: root.to_owned(),
            hide: hide.clone(),
            staged,
            asked: false,
        };
        Step::Run(locate(root), counts)
    }
}

impl Op for Counts {
    type Output = BTreeMap<String, GitLines>;

    fn ran(self, answer: Answer) -> Step<Self> {
        if self.asked {
            let counts = answer.exited(0).then(|| parse_numstat(&answer.text()));
            return Step::Done(Ok(counts.unwrap_or_default()));
        }
        let Some(at) = located(&self.hide, &answer) else {
            return Step::Done(Ok(BTreeMap::new()));
        };
        let plan = if self.staged {
            here(
                &self.root,
                &at,
                &["diff", "--numstat", "-z", "-M", "--relative", "--cached"],
            )
        } else {
            here(&self.root, &at, &["diff", "--numstat", "-z", "--relative"])
        };
        Step::Run(
            plan,
            Self {
                asked: true,
                ..self
            },
        )
    }
}

/// What git ignores under the folder.
#[derive(Debug, Clone)]
pub struct Ignored {
    root: String,
    hide: Hide,
    asked: bool,
}

impl Ignored {
    pub(super) fn start(root: &str, hide: &Hide) -> Step<Self> {
        let ignored = Self {
            root: root.to_owned(),
            hide: hide.clone(),
            asked: false,
        };
        Step::Run(locate(root), ignored)
    }
}

impl Op for Ignored {
    type Output = Ignores;

    fn ran(self, answer: Answer) -> Step<Self> {
        if self.asked {
            if !answer.exited(0) {
                return Step::Done(Ok(Ignores::NotRead));
            }
            let text = answer.text();
            let paths = (text.split('\0'))
                .filter(|path| !path.is_empty() && !self.hide.covers(&self.root, path))
                .map(str::to_owned)
                .collect();
            return Step::Done(Ok(Ignores::Read(paths)));
        }
        let Some(at) = located(&self.hide, &answer) else {
            return Step::Done(Ok(Ignores::NotRead));
        };
        let args = [
            "ls-files",
            "--others",
            "--ignored",
            "--exclude-standard",
            "--directory",
            "-z",
        ];
        let plan = here(&self.root, &at, &args);
        Step::Run(
            plan,
            Self {
                asked: true,
                ..self
            },
        )
    }
}

/// The merge, rebase or other operation under way in the repository; none when git does not say.
#[derive(Debug, Clone, Copy)]
pub struct Underway;

impl Underway {
    pub(super) fn start(root: &str) -> Step<Self> {
        let plan = Plan::new(root, ["cat-file", "--batch-check"]).fed(UNDER_WAY.to_vec());
        Step::Run(plan, Self)
    }
}

impl Op for Underway {
    type Output = Option<Open<GitOperation>>;

    fn ran(self, answer: Answer) -> Step<Self> {
        let under_way = answer
            .exited(0)
            .then(|| operation(&answer.text()))
            .flatten();
        Step::Done(Ok(under_way.map(Into::into)))
    }
}

/// The remote a push goes to, its address without credentials, and the branch its `HEAD` names.
#[derive(Debug, Clone)]
pub struct Pushing {
    root: String,
    /// The remote read, once git said: its default branch is then asked.
    pushed: Option<Pushed>,
}

impl Pushing {
    pub(super) fn start(root: &str) -> Step<Self> {
        let pushing = Self {
            root: root.to_owned(),
            pushed: None,
        };
        Step::Run(Plan::new(root, ["remote", "-v"]), pushing)
    }
}

impl Op for Pushing {
    type Output = Pushed;

    fn ran(self, answer: Answer) -> Step<Self> {
        let Some(mut pushed) = self.pushed else {
            let read = answer
                .exited(0)
                .then(|| push_remote(&answer.text()))
                .flatten();
            let Some((remote, url)) = read else {
                return Step::Done(Ok(Pushed::default()));
            };
            let head = format!("refs/remotes/{remote}/HEAD");
            let plan = Plan::new(
                &self.root,
                ["symbolic-ref", "--quiet", "--short", head.as_str()],
            );
            let pushed = Pushed {
                remote: Some(remote),
                url,
                default_branch: None,
            };
            return Step::Run(
                plan,
                Self {
                    pushed: Some(pushed),
                    ..self
                },
            );
        };
        let prefix = format!("{}/", pushed.remote.as_deref().unwrap_or_default());
        let text = answer.text();
        pushed.default_branch = (answer.exited(0))
            .then(|| text.trim().strip_prefix(prefix.as_str()).map(str::to_owned))
            .flatten()
            .filter(|branch| !branch.is_empty());
        Step::Done(Ok(pushed))
    }
}
