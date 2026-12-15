//! One change block of a file staged, unstaged or reverted: the file's diff read again, the
//! block found in it as the client saw it (refused `stale` when it is not), and its patch alone
//! given to `git apply`.

use localixd_contracts::ext::files::{EntryPath, Root};
use localixd_contracts::ext::git::{GIT_DIFF_BYTES, GitBlock, GitBlockAction, GitErrorKind};

use crate::error::{GitError, check};
use crate::hide::{Hide, InRepository, locate, located, pathspecs};
use crate::hunk::patch_for;
use crate::plan::{Answer, Op, Plan, Step};

/// The diff a block is read from: the whole file as context, paths from the folder.
const READ: [&str; 6] = [
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    "--unified=2147483647",
    "--relative",
];

/// A block applied.
#[derive(Debug, Clone)]
pub struct Apply {
    root: String,
    path: String,
    from: Option<String>,
    action: GitBlockAction,
    block: GitBlock,
    hide: Hide,
    state: Applying,
}

#[derive(Debug, Clone, Copy)]
enum Applying {
    /// Where the repository's top is, for the folders hidden in it.
    Top,
    /// The file's diff, the block looked for in it.
    Read,
    /// The block's patch applied.
    Applied,
}

impl Apply {
    /// The first step; a path in a hidden folder is refused before git is asked.
    pub fn start(
        root: &Root,
        (path, from): (&EntryPath, Option<&EntryPath>),
        action: GitBlockAction,
        block: GitBlock,
        hide: &Hide,
    ) -> Step<Self> {
        let root = root.as_str();
        let named = std::iter::once(path).chain(from);
        if let Some(hidden) = named
            .into_iter()
            .find(|path| hide.covers(root, path.as_str()))
        {
            return Step::Done(Err(GitError::Hidden {
                path: hidden.as_str().to_owned(),
            }));
        }
        let apply = Self {
            root: root.to_owned(),
            path: path.as_str().to_owned(),
            from: from.map(|from| from.as_str().to_owned()),
            action,
            block,
            hide: hide.clone(),
            state: Applying::Top,
        };
        if hide.is_empty() {
            apply.read(None)
        } else {
            Step::Run(locate(root), apply)
        }
    }

    /// The staged diff for `unstage` (a rename with where it came from), else the work tree's.
    fn read(self, hidden: Option<&InRepository>) -> Step<Self> {
        let staged = matches!(self.action, GitBlockAction::Unstage);
        let mut paths = vec![self.path.as_str()];
        if staged {
            paths.extend(self.from.as_deref());
        }
        let (specs, reading) = pathspecs(hidden, paths);
        let mut args: Vec<String> = READ.map(str::to_owned).to_vec();
        if staged {
            args.extend(["--cached", "-M"].map(str::to_owned));
        }
        args.push("--".to_owned());
        args.extend(specs);
        let plan = Plan::owned(&self.root, args)
            .reading(reading)
            .limited(GIT_DIFF_BYTES);
        Step::Run(
            plan,
            Self {
                state: Applying::Read,
                ..self
            },
        )
    }

    fn apply_args(&self) -> &'static [&'static str] {
        match self.action {
            GitBlockAction::Stage => &["apply", "--cached", "--unidiff-zero", "-"],
            GitBlockAction::Unstage => &["apply", "--cached", "-R", "--unidiff-zero", "-"],
            GitBlockAction::Revert => &["apply", "-R", "--unidiff-zero", "-"],
        }
    }
}

fn stale() -> GitError {
    GitError::refused(
        GitErrorKind::Stale,
        "the block is no longer where it was seen: read the diff again",
    )
}

impl Op for Apply {
    type Output = ();

    fn ran(self, answer: Answer) -> Step<Self> {
        match self.state {
            Applying::Top => {
                let hidden = located(&self.hide, &answer);
                self.read(hidden.as_ref())
            }
            Applying::Read => {
                if let Err(error) = check(&answer) {
                    return Step::Done(Err(error));
                }
                let found = (!answer.cut)
                    .then(|| patch_for(&answer.text(), &self.block))
                    .flatten();
                let Some(patch) = found else {
                    return Step::Done(Err(stale()));
                };
                let args = self
                    .apply_args()
                    .iter()
                    .map(|arg| (*arg).to_owned())
                    .collect();
                let plan = Plan::owned(&self.root, args).fed(patch.into_bytes());
                Step::Run(
                    plan,
                    Self {
                        state: Applying::Applied,
                        ..self
                    },
                )
            }
            Applying::Applied => Step::Done(check(&answer)),
        }
    }
}
