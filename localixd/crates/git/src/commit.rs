//! Committing what is staged: a new commit, or the last one made again (`amend`), with every
//! tracked file under the folder staged first when asked (`all`).

use localixd_contracts::ext::files::Root;
use localixd_contracts::ext::git::{CommitMessage, GitErrorKind};

use crate::error::{GitError, check};
use crate::hide::{Hide, locate, located, pathspecs};
use crate::plan::{Answer, COMMIT_DEADLINE, Op, Plan, Step};
use crate::refs::{head, head_commit};

/// What a commit is asked to be.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Making {
    /// A new commit with this message.
    New(CommitMessage),
    /// The last commit again, with this message or, with none, its own.
    Amend(Option<CommitMessage>),
}

/// Commits what is staged, as the person: their `user.name` and `user.email` (refused without
/// them, rather than a name git would guess), their hooks and signing. Answers the new commit.
#[derive(Debug, Clone)]
pub struct Commit {
    root: String,
    hide: Hide,
    making: Making,
    all: bool,
    state: Committing,
}

#[derive(Debug, Clone, Copy)]
enum Committing {
    /// The head, for the refusal of a folder in no repository and of an amend with no commit.
    Repository,
    /// Where the repository's top is, for what `all` leaves out.
    Top,
    /// Every tracked file under the folder staged.
    Tracked,
    /// Whether anything is staged.
    Staged,
    /// The person's name, then their email.
    Name,
    Email,
    /// The commit itself.
    Commit,
    /// The new head.
    Made,
}

impl Commit {
    /// The first step.
    pub fn start(root: &Root, making: Making, all: bool, hide: &Hide) -> Step<Self> {
        let commit = Self {
            root: root.as_str().to_owned(),
            hide: hide.clone(),
            making,
            all,
            state: Committing::Repository,
        };
        Step::Run(head(root.as_str()), commit)
    }

    fn then(self, state: Committing, plan: Plan) -> Step<Self> {
        Step::Run(plan, Self { state, ..self })
    }

    /// After the files are staged: an amend needs nothing staged, a new commit something.
    fn staged(self) -> Step<Self> {
        let root = self.root.clone();
        match self.making {
            Making::Amend(_) => self.then(
                Committing::Name,
                Plan::new(&root, ["config", "--get", "user.name"]),
            ),
            Making::New(_) => self.then(
                Committing::Staged,
                Plan::new(&root, ["diff", "--cached", "--quiet"]),
            ),
        }
    }

    fn commit_args(&self) -> Vec<String> {
        let mut args: Vec<String> = ["commit", "-q"].map(str::to_owned).to_vec();
        let message = match &self.making {
            Making::New(message) => Some(message),
            Making::Amend(message) => {
                args.push("--amend".to_owned());
                message.as_ref()
            }
        };
        match message {
            Some(message) => args.extend(["-m".to_owned(), message.as_str().to_owned()]),
            None => args.push("--no-edit".to_owned()),
        }
        args
    }
}

/// Whether `git config --get` found a value that is not blank.
fn configured(answer: &Answer) -> bool {
    answer.exited(0) && !answer.text().trim().is_empty()
}

fn no_identity() -> GitError {
    GitError::refused(
        GitErrorKind::NoIdentity,
        "git has no user.name or user.email to commit as",
    )
}

impl Op for Commit {
    type Output = String;

    fn ran(self, answer: Answer) -> Step<Self> {
        let root = self.root.clone();
        match self.state {
            Committing::Repository => match head_commit(&answer) {
                Err(error) => Step::Done(Err(error)),
                Ok(None) if matches!(self.making, Making::Amend(_)) => Step::Done(Err(
                    GitError::refused(GitErrorKind::NoCommit, "there is no commit to amend"),
                )),
                Ok(_) if self.all => self.then(Committing::Top, locate(&root)),
                Ok(_) => self.staged(),
            },
            Committing::Top => {
                let hidden = located(&self.hide, &answer);
                let (specs, reading) = pathspecs(hidden.as_ref(), ["."]);
                let mut args: Vec<String> = ["add", "-u", "--"].map(str::to_owned).to_vec();
                args.extend(specs);
                let plan = Plan::owned(&root, args).reading(reading);
                self.then(Committing::Tracked, plan)
            }
            Committing::Tracked => match check(&answer) {
                Err(error) => Step::Done(Err(error)),
                Ok(()) => self.staged(),
            },
            Committing::Staged if answer.exited(0) => Step::Done(Err(GitError::refused(
                GitErrorKind::NothingStaged,
                "nothing is staged to commit",
            ))),
            Committing::Staged => match (answer.exited(1), check(&answer)) {
                (false, Err(error)) => Step::Done(Err(error)),
                _ => self.then(
                    Committing::Name,
                    Plan::new(&root, ["config", "--get", "user.name"]),
                ),
            },
            Committing::Name | Committing::Email if !configured(&answer) => {
                Step::Done(Err(no_identity()))
            }
            Committing::Name => self.then(
                Committing::Email,
                Plan::new(&root, ["config", "--get", "user.email"]),
            ),
            Committing::Email => {
                let plan = Plan::owned(&root, self.commit_args()).until(COMMIT_DEADLINE);
                self.then(Committing::Commit, plan)
            }
            Committing::Commit => match check(&answer) {
                Err(error) => Step::Done(Err(error)),
                Ok(()) => self.then(Committing::Made, head(&root)),
            },
            Committing::Made => Step::Done(head_commit(&answer).and_then(|made| {
                made.ok_or_else(|| {
                    GitError::refused(GitErrorKind::Failed, "the commit was not made")
                })
            })),
        }
    }
}
