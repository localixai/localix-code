//! The changes that reach a remote: a fetch, a pull, a push. Each first reads the remotes and is
//! refused `no-remote` with none; a push with no upstream goes to `origin`, else to the only
//! remote, made its upstream. The network and the person's hooks may be slow: these runs have
//! [`NETWORK_DEADLINE`].

use localixd_contracts::ext::files::Root;
use localixd_contracts::ext::git::GitErrorKind;

use crate::counts::push_remote;
use crate::error::{GitError, check};
use crate::plan::{Answer, NETWORK_DEADLINE, Op, Plan, Step};

/// Which change reaches the remote.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reach {
    /// Every remote's branches fetched.
    Fetch,
    /// The upstream merged into the branch, git's own message for a merge.
    Pull,
    /// The branch pushed.
    Push,
}

/// A change that reaches a remote.
#[derive(Debug, Clone)]
pub struct Remote {
    root: String,
    reach: Reach,
    state: Reaching,
}

#[derive(Debug, Clone)]
enum Reaching {
    /// The remotes.
    Remotes,
    /// Whether the branch has an upstream, for a push; the remotes known.
    Upstream(String),
    /// The change itself.
    Ran,
}

fn no_remote(message: &str) -> GitError {
    GitError::refused(GitErrorKind::NoRemote, message)
}

impl Remote {
    /// The first step: the remotes.
    pub fn start(root: &Root, reach: Reach) -> Step<Self> {
        let remote = Self {
            root: root.as_str().to_owned(),
            reach,
            state: Reaching::Remotes,
        };
        Step::Run(Plan::new(root.as_str(), ["remote"]), remote)
    }

    fn then(self, state: Reaching, plan: Plan) -> Step<Self> {
        Step::Run(plan, Self { state, ..self })
    }

    fn network<const N: usize>(&self, args: [&str; N]) -> Plan {
        Plan::new(&self.root, args).until(NETWORK_DEADLINE)
    }
}

impl Op for Remote {
    type Output = ();

    fn ran(mut self, answer: Answer) -> Step<Self> {
        match std::mem::replace(&mut self.state, Reaching::Ran) {
            Reaching::Remotes => {
                if let Err(error) = check(&answer) {
                    return Step::Done(Err(error));
                }
                let remotes = answer.text();
                if remotes.trim().is_empty() {
                    return Step::Done(Err(no_remote("the repository has no remote")));
                }
                match self.reach {
                    Reach::Fetch => {
                        let plan = self.network(["fetch", "-q"]);
                        self.then(Reaching::Ran, plan)
                    }
                    Reach::Pull => {
                        let plan = self.network(["pull", "-q", "--no-edit"]);
                        self.then(Reaching::Ran, plan)
                    }
                    Reach::Push => {
                        let plan = Plan::new(
                            &self.root,
                            ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
                        );
                        self.then(Reaching::Upstream(remotes), plan)
                    }
                }
            }
            Reaching::Upstream(_) if answer.exited(0) => {
                let plan = self.network(["push", "-q"]);
                self.then(Reaching::Ran, plan)
            }
            Reaching::Upstream(remotes) => match push_remote(&remotes) {
                None => Step::Done(Err(no_remote(
                    "the branch has no upstream and no remote is origin or the only one",
                ))),
                Some((remote, _)) if remote.starts_with('-') => {
                    Step::Done(Err(no_remote("a remote name may not start with '-'")))
                }
                Some((remote, _)) => {
                    let plan = self.network([
                        "push",
                        "-q",
                        "-u",
                        "--end-of-options",
                        remote.as_str(),
                        "HEAD",
                    ]);
                    self.then(Reaching::Ran, plan)
                }
            },
            Reaching::Ran => Step::Done(check(&answer)),
        }
    }
}
