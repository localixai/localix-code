//! What a chat is given of a repository: the changes under the folder as one patch (the work
//! tree, or what is staged, against the head, or against nothing before the first commit) with
//! the names of the files git does not track yet; a branch's commits since its merge base with
//! another, as one patch; and one commit as git shows it, its changes under the folder alone.

use localixd_contracts::ext::files::Root;
use localixd_contracts::ext::git::{
    BranchName, CommitHash, GIT_DIFF_BYTES, GIT_FILES, GitPatchResult, GitShowResult, PatchOf,
};

use crate::error::check;
use crate::hide::{Hide, InRepository, Specs, locate, located, pathspecs};
use crate::plan::{Answer, Op, Plan, Step};
use crate::refs::{commit_of, head, head_commit, no_branch};

/// The changes under a folder as one patch.
#[derive(Debug, Clone)]
pub struct Patch {
    root: String,
    of: PatchOf,
    hide: Hide,
    /// The folder, once the repository's top is known its hidden folders left out.
    specs: Specs,
    state: Patching,
}

#[derive(Debug, Clone)]
enum Patching {
    Top,
    /// The head, or the empty tree to diff against before the first commit.
    Head,
    EmptyTree,
    /// Whether the base names a commit.
    Base(BranchName),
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
            specs: pathspecs(None, ["."]),
            state: Patching::Top,
        };
        Step::Run(locate(root.as_str()), patch)
    }

    fn then(self, state: Patching, plan: Plan) -> Step<Self> {
        Step::Run(plan, Self { state, ..self })
    }

    /// The diff against `base`.
    fn diff(self, base: &str) -> Step<Self> {
        let mut args = vec!["diff", "--no-color", "--no-ext-diff", "--no-textconv"];
        if self.of == PatchOf::Staged {
            args.push("--cached");
        }
        args.push(base);
        let plan = (self.specs.plan(&self.root, &args)).limited(GIT_DIFF_BYTES);
        self.then(Patching::Diff, plan)
    }
}

impl Op for Patch {
    type Output = GitPatchResult;

    fn ran(mut self, answer: Answer) -> Step<Self> {
        match std::mem::replace(&mut self.state, Patching::Top) {
            Patching::Top => {
                let hidden = located(&self.hide, &answer);
                self.specs = pathspecs(hidden.as_ref(), ["."]);
                let plan = head(&self.root);
                self.then(Patching::Head, plan)
            }
            Patching::Head => match head_commit(&answer) {
                Err(error) => Step::Done(Err(error)),
                Ok(Some(_)) => match &self.of {
                    PatchOf::Since(base) => {
                        let base = base.clone();
                        let plan = commit_of(&self.root, &base);
                        self.then(Patching::Base(base), plan)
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
            Patching::Base(base) if answer.exited(0) => self.diff(&format!("{base}...HEAD")),
            Patching::Base(base) => Step::Done(Err(no_branch(&base))),
            Patching::Diff => {
                if let Err(error) = check(&answer) {
                    return Step::Done(Err(error));
                }
                let (patch, cut) = (answer.text(), answer.cut);
                if self.of != PatchOf::WorkTree {
                    return Step::Done(Ok(result(patch, Vec::new(), cut)));
                }
                let args = ["ls-files", "--others", "--exclude-standard", "-z"];
                let plan = self.specs.plan(&self.root, &args);
                self.then(Patching::Untracked(patch, cut), plan)
            }
            Patching::Untracked(patch, cut) => {
                if let Err(error) = check(&answer) {
                    return Step::Done(Err(error));
                }
                let mut names = self.hide.visible(&self.root, &answer);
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

/// One commit as git shows it: its header, what it touched under the folder and its patch.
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

    /// `git show` of the commit's header (`--sparse`: with nothing of the folder in it too) and its
    /// changes under the folder, every hidden folder of the repository left out. A merge keeps every
    /// parent (`--full-history`): with a path named, git else drops those it is equal to there, and
    /// what it brought to the others with them. The hash is asked for as a commit's: git shows any
    /// other object whole, whatever paths are named.
    fn show(self, hidden: Option<&InRepository>) -> Step<Self> {
        let commit = format!("{}^{{commit}}", self.commit);
        let args = [
            "show",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "--no-show-signature",
            "--stat",
            "--patch",
            "--sparse",
            "--full-history",
            commit.as_str(),
        ];
        let plan = pathspecs(hidden, ["."])
            .plan(&self.root, &args)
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
