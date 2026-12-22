//! One file's unified diff: the work tree against the index, or with `staged`
//! the index against the head. A file git does not track yet is compared with nothing, so it
//! reads as all added.

use localixd_contracts::ext::files::{EntryPath, Root};
use localixd_contracts::ext::git::{GIT_DIFF_BYTES, GitDiffResult};

use crate::error::GitError;
use crate::hide::{Hide, InRepository, locate, located, pathspecs};
use crate::plan::{Answer, Op, Plan, Step};

const BASE: [&str; 4] = ["diff", "--no-color", "--no-ext-diff", "--no-textconv"];

/// Which of a file's diffs is asked for, and how.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Shown {
    /// What is staged against the head, rather than the work tree against the index.
    pub staged: bool,
    /// The whole file as context, rather than three lines about each change.
    pub whole: bool,
    /// Where a staged rename came from: the two paths diffed as one rename.
    pub from: Option<EntryPath>,
}

/// As many lines of context as a file can have: the whole file around its changes.
const WHOLE: &str = "--unified=2147483647";

/// A file's diff.
#[derive(Debug, Clone)]
pub struct Diff {
    root: String,
    path: String,
    staged: bool,
    whole: bool,
    from: Option<String>,
    hide: Hide,
    /// What of the hidden folders is in the repository, once its top is known.
    hidden: Option<InRepository>,
    state: Asked,
}

#[derive(Debug, Clone)]
enum Asked {
    /// Where the repository's top is.
    Top,
    /// The tracked file's diff.
    Tracked,
    /// Whether the file is untracked, the tracked (empty) diff kept.
    Untracked(Answer),
    /// The untracked file against nothing.
    New,
}

impl Diff {
    /// The first step; a path in a hidden folder is refused before git is asked.
    pub fn start(root: &Root, path: &EntryPath, shown: Shown, hide: &Hide) -> Step<Self> {
        let root = root.as_str();
        if let Err(hidden) = hide.refuse(root, path, shown.from.as_ref()) {
            return Step::Done(Err(hidden));
        }
        let diff = Self {
            root: root.to_owned(),
            path: path.as_str().to_owned(),
            staged: shown.staged,
            whole: shown.whole,
            from: shown.from.map(|from| from.as_str().to_owned()),
            hide: hide.clone(),
            hidden: None,
            state: Asked::Top,
        };
        Step::Run(locate(root), diff)
    }

    /// [`BASE`] and the diff's own options.
    fn options(&self) -> Vec<&'static str> {
        let mut args = BASE.to_vec();
        if self.whole {
            args.push(WHOLE);
        }
        args
    }

    fn tracked(self) -> Step<Self> {
        let paths = std::iter::once(self.path.as_str()).chain(self.from.as_deref());
        let specs = pathspecs(self.hidden.as_ref(), paths);
        let mut args = self.options();
        // Paths from the folder, as the status names them.
        args.push("--relative");
        if self.staged {
            args.push("--cached");
        }
        if self.from.is_some() {
            args.push("-M");
        }
        let plan = specs.plan(&self.root, &args).limited(GIT_DIFF_BYTES);
        self.then(Asked::Tracked, plan)
    }

    fn then(self, state: Asked, plan: Plan) -> Step<Self> {
        Step::Run(plan, Self { state, ..self })
    }
}

impl Op for Diff {
    type Output = GitDiffResult;

    fn ran(self, answer: Answer) -> Step<Self> {
        match self.state {
            Asked::Top => {
                let hidden = located(&self.hide, &answer);
                Self { hidden, ..self }.tracked()
            }
            Asked::Tracked if !answer.exited(0) => {
                Step::Done(Err(GitError::failed("diff", &answer)))
            }
            Asked::Tracked if answer.out.is_empty() && !self.staged => {
                // Past what is hidden, as every run that takes paths: the file is compared with
                // nothing, by its name alone, only when it is listed here.
                let plan = pathspecs(self.hidden.as_ref(), [self.path.as_str()]).plan(
                    &self.root,
                    &["ls-files", "--others", "--exclude-standard", "-z"],
                );
                self.then(Asked::Untracked(answer), plan)
            }
            Asked::Untracked(tracked) if !answer.exited(0) || answer.out.is_empty() => {
                Step::Done(Ok(result(&tracked)))
            }
            Asked::Untracked(_) => {
                // `--no-index` exits 1 when the two differ, which a new file always does.
                let compared = ["--no-index", "--", "/dev/null", self.path.as_str()];
                let args = self.options().into_iter().chain(compared);
                let args = args.map(str::to_owned).collect();
                let plan = Plan::owned(&self.root, args).limited(GIT_DIFF_BYTES);
                self.then(Asked::New, plan)
            }
            Asked::Tracked | Asked::New => Step::Done(Ok(result(&answer))),
        }
    }
}

fn result(answer: &Answer) -> GitDiffResult {
    GitDiffResult {
        diff: answer.text(),
        truncated: answer.cut,
        meta: None,
    }
}
