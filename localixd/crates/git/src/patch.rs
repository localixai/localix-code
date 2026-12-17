//! What a chat is given of a repository: the changes under the folder as one patch (the work
//! tree, or what is staged, against the head, or against nothing before the first commit) with
//! the names of the files git does not track yet; a branch's commits since its merge base with
//! another, as one patch; and one commit as git shows it.

use localixd_contracts::ext::files::Root;
use localixd_contracts::ext::git::{
    CommitHash, GIT_DIFF_BYTES, GIT_FILES, GitErrorKind, GitPatchResult, GitShowResult, PatchOf,
};

use crate::error::{GitError, check};
use crate::hide::{Hide, InRepository, excluding, locate, located, pathspecs};
use crate::plan::{Answer, Op, Pathspecs, Plan, Step};
use crate::refs::{head, head_commit};

/// The changes under a folder as one patch.
#[derive(Debug, Clone)]
pub struct Patch {
    root: String,
    of: PatchOf,
    hide: Hide,
    specs: Vec<String>,
    reading: Pathspecs,
    state: Patching,
}

#[derive(Debug, Clone)]
enum Patching {
    Top,
    /// The head, or the empty tree to diff against before the first commit.
    Head,
    EmptyTree,
    /// Whether the base names a commit.
    Base,
    /// The diff.
    Diff,
    /// The untracked names, the patch read.
    Untracked(String, bool),
}

impl Patch {
    /// The first step: where the repository's top is.
    pub fn start(root: &Root, of: PatchOf, hide: &Hide) -> Step<Self> {
        let patch = Self {
            root: root.as_str().to_owned(),
            of,
            hide: hide.clone(),
            specs: Vec::new(),
            reading: Pathspecs::Literal,
            state: Patching::Top,
        };
        Step::Run(locate(root.as_str()), patch)
    }

    fn then(self, state: Patching, plan: Plan) -> Step<Self> {
        Step::Run(plan, Self { state, ..self })
    }

    fn here(&self, args: Vec<String>) -> Plan {
        let mut args = args;
        args.push("--".to_owned());
        args.extend(self.specs.iter().cloned());
        Plan::owned(&self.root, args).reading(self.reading)
    }

    /// The diff against `base`.
    fn diff(self, base: &str) -> Step<Self> {
        let mut args: Vec<String> = ["diff", "--no-color", "--no-ext-diff", "--no-textconv"]
            .map(str::to_owned)
            .to_vec();
        if self.of == PatchOf::Staged {
            args.push("--cached".to_owned());
        }
        args.push(base.to_owned());
        let plan = self.here(args).limited(GIT_DIFF_BYTES);
        self.then(Patching::Diff, plan)
    }
}

impl Op for Patch {
    type Output = GitPatchResult;

    fn ran(self, answer: Answer) -> Step<Self> {
        match self.state.clone() {
            Patching::Top => {
                let hidden = located(&self.hide, &answer);
                let (specs, reading) = pathspecs(hidden.as_ref(), ["."]);
                let plan = head(&self.root);
                Self {
                    specs,
                    reading,
                    ..self
                }
                .then(Patching::Head, plan)
            }
            Patching::Head => match head_commit(&answer) {
                Err(error) => Step::Done(Err(error)),
                Ok(Some(_)) => match &self.of {
                    PatchOf::Since(base) => {
                        let commit = format!("{base}^{{commit}}");
                        let args = ["rev-parse", "-q", "--verify", "--end-of-options", &commit];
                        let plan = Plan::new(&self.root, args);
                        self.then(Patching::Base, plan)
                    }
                    PatchOf::WorkTree | PatchOf::Staged => self.diff("HEAD"),
                },
                // No commit yet: a branch has nothing since any base.
                Ok(None) if matches!(self.of, PatchOf::Since(_)) => {
                    Step::Done(Ok(result(String::new(), Vec::new(), false)))
                }
                Ok(None) => {
                    let plan = Plan::new(&self.root, ["hash-object", "-t", "tree", "--stdin"])
                        .fed(Vec::new());
                    self.then(Patching::EmptyTree, plan)
                }
            },
            Patching::EmptyTree => {
                if let Err(error) = check(&answer) {
                    return Step::Done(Err(error));
                }
                let tree = answer.text().trim().to_owned();
                self.diff(&tree)
            }
            Patching::Base => match &self.of {
                PatchOf::Since(base) if answer.exited(0) => {
                    let since = format!("{base}...HEAD");
                    self.diff(&since)
                }
                PatchOf::Since(base) => Step::Done(Err(GitError::refused(
                    GitErrorKind::UnknownBranch,
                    format!("there is no branch {base}"),
                ))),
                PatchOf::WorkTree | PatchOf::Staged => self.diff("HEAD"),
            },
            Patching::Diff => {
                if let Err(error) = check(&answer) {
                    return Step::Done(Err(error));
                }
                let (patch, cut) = (answer.text(), answer.cut);
                if self.of != PatchOf::WorkTree {
                    return Step::Done(Ok(result(patch, Vec::new(), cut)));
                }
                let args = ["ls-files", "--others", "--exclude-standard", "-z"]
                    .map(str::to_owned)
                    .to_vec();
                let plan = self.here(args);
                self.then(Patching::Untracked(patch, cut), plan)
            }
            Patching::Untracked(patch, cut) => {
                if let Err(error) = check(&answer) {
                    return Step::Done(Err(error));
                }
                let text = answer.text();
                let mut names: Vec<String> = (text.split('\0'))
                    .filter(|name| !name.is_empty() && !self.hide.covers(&self.root, name))
                    .map(str::to_owned)
                    .collect();
                let more = names.len() > GIT_FILES;
                names.truncate(GIT_FILES);
                Step::Done(Ok(result(patch, names, cut || more)))
            }
        }
    }
}

fn result(patch: String, untracked: Vec<String>, truncated: bool) -> GitPatchResult {
    GitPatchResult {
        patch,
        untracked,
        truncated,
        meta: None,
    }
}

/// One commit as git shows it: its header, what it touched and its patch.
#[derive(Debug, Clone)]
pub struct Show {
    root: String,
    commit: String,
    hide: Hide,
    shown: bool,
}

impl Show {
    /// The first step: where the repository's top is.
    pub fn start(root: &Root, commit: &CommitHash, hide: &Hide) -> Step<Self> {
        let show = Self {
            root: root.as_str().to_owned(),
            commit: commit.as_str().to_owned(),
            hide: hide.clone(),
            shown: false,
        };
        Step::Run(locate(root.as_str()), show)
    }

    /// `git show` of the whole commit, every hidden folder of the repository left out.
    fn show(self, hidden: Option<&InRepository>) -> Step<Self> {
        let mut args: Vec<String> = [
            "show",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "--stat",
            "--patch",
            self.commit.as_str(),
            "--",
        ]
        .map(str::to_owned)
        .to_vec();
        let mut reading = Pathspecs::Literal;
        if let Some(hidden) = hidden {
            args.push(":(top,literal)".to_owned());
            args.extend(excluding(hidden));
            reading = Pathspecs::Magic;
        }
        let plan = Plan::owned(&self.root, args)
            .reading(reading)
            .limited(GIT_DIFF_BYTES);
        Step::Run(
            plan,
            Self {
                shown: true,
                ..self
            },
        )
    }
}

impl Op for Show {
    type Output = GitShowResult;

    fn ran(self, answer: Answer) -> Step<Self> {
        if !self.shown {
            let hidden = located(&self.hide, &answer);
            return self.show(hidden.as_ref());
        }
        Step::Done(check(&answer).map(|()| GitShowResult {
            text: answer.text(),
            truncated: answer.cut,
            meta: None,
        }))
    }
}
