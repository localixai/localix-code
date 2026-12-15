//! The changes of a repository that name no file: a new branch switched to, the last commit
//! undone with its changes left staged, and a folder made a repository.

use localixd_contracts::ext::files::Root;
use localixd_contracts::ext::git::{BranchName, GitErrorKind};

use crate::error::{GitError, check};
use crate::plan::{Answer, CHECKOUT_DEADLINE, Op, Plan, Step};
use crate::refs::{head, head_commit};

/// One git run whose success is the whole change.
#[derive(Debug, Clone)]
pub struct Once;

impl Once {
    /// A local branch made at the head and switched to.
    pub fn branch(root: &Root, name: &BranchName) -> Step<Self> {
        let plan =
            Plan::new(root.as_str(), ["switch", "-c", name.as_str()]).until(CHECKOUT_DEADLINE);
        Step::Run(plan, Self)
    }

    /// The folder made a repository (another inside one is git's to allow).
    pub fn init(root: &Root) -> Step<Self> {
        Step::Run(Plan::new(root.as_str(), ["init", "-q"]), Self)
    }
}

impl Op for Once {
    type Output = ();

    fn ran(self, answer: Answer) -> Step<Self> {
        Step::Done(check(&answer))
    }
}

/// The last commit undone, its changes left staged: the branch moves back to its parent, or,
/// for the first commit, has none again.
#[derive(Debug, Clone)]
pub struct Uncommit {
    root: String,
    state: Undoing,
}

#[derive(Debug, Clone, Copy)]
enum Undoing {
    /// The head: there must be a commit.
    Head,
    /// Whether it has a parent.
    Parent,
    /// The branch moved.
    Moved,
}

impl Uncommit {
    /// The first step.
    pub fn start(root: &Root) -> Step<Self> {
        let undo = Self {
            root: root.as_str().to_owned(),
            state: Undoing::Head,
        };
        Step::Run(head(root.as_str()), undo)
    }

    fn then(self, state: Undoing, plan: Plan) -> Step<Self> {
        Step::Run(plan, Self { state, ..self })
    }
}

impl Op for Uncommit {
    type Output = ();

    fn ran(self, answer: Answer) -> Step<Self> {
        let root = self.root.clone();
        match self.state {
            Undoing::Head => match head_commit(&answer) {
                Err(error) => Step::Done(Err(error)),
                Ok(None) => Step::Done(Err(GitError::refused(
                    GitErrorKind::NoCommit,
                    "there is no commit to undo",
                ))),
                Ok(Some(_)) => self.then(
                    Undoing::Parent,
                    Plan::new(&root, ["rev-parse", "-q", "--verify", "HEAD~1^{commit}"]),
                ),
            },
            Undoing::Parent if answer.exited(0) => self.then(
                Undoing::Moved,
                Plan::new(&root, ["reset", "-q", "--soft", "HEAD~1"]),
            ),
            Undoing::Parent => self.then(
                Undoing::Moved,
                Plan::new(&root, ["update-ref", "-d", "HEAD"]),
            ),
            Undoing::Moved => Step::Done(check(&answer)),
        }
    }
}
