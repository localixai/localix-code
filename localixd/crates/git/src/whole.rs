//! A change to everything under the folder at once: all of it staged, unstaged, or thrown away.
//! The folder is the pathspec, every hidden folder left out of it; a discard answers the
//! untracked files and folders it left for the shell to move to the person's trash, when asked
//! to trash them rather than delete them.

use localixd_contracts::ext::files::Root;

use crate::error::check;
use crate::hide::{Hide, InRepository, locate, located, pathspecs};
use crate::plan::{Answer, Op, Pathspecs, Plan, Step};
use crate::refs::{head, head_commit};

/// What is done to everything under the folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Everything {
    /// Every change staged, untracked files too.
    Stage,
    /// Everything staged taken out of the index.
    Unstage,
    /// Every change thrown away: tracked files back to the index, untracked ones deleted, or
    /// answered to be moved to the trash with `trash`.
    Discard {
        /// Untracked files are answered rather than deleted.
        trash: bool,
    },
}

/// Everything under a folder changed.
#[derive(Debug, Clone)]
pub struct Whole {
    root: String,
    hide: Hide,
    what: Everything,
    specs: Vec<String>,
    reading: Pathspecs,
    state: Doing,
}

#[derive(Debug, Clone, Copy)]
enum Doing {
    /// Where the repository's top is, for the folders hidden in it.
    Top,
    /// Whether the head is born, for an unstage.
    Born,
    /// Whether any tracked file differs from the index, for a discard.
    Differs,
    /// The tracked files restored, for a discard.
    Restored,
    /// The untracked files and folders, for a discard.
    Untracked,
    /// The one change made.
    Done,
}

impl Whole {
    /// The first step: where the repository's top is.
    pub fn start(root: &Root, what: Everything, hide: &Hide) -> Step<Self> {
        let whole = Self {
            root: root.as_str().to_owned(),
            hide: hide.clone(),
            what,
            specs: Vec::new(),
            reading: Pathspecs::Literal,
            state: Doing::Top,
        };
        Step::Run(locate(root.as_str()), whole)
    }

    fn then(self, state: Doing, plan: Plan) -> Step<Self> {
        Step::Run(plan, Self { state, ..self })
    }

    /// `args -- <the folder>`, its hidden folders left out.
    fn here(&self, args: &[&str]) -> Plan {
        let mut owned: Vec<String> = args.iter().map(|arg| (*arg).to_owned()).collect();
        owned.push("--".to_owned());
        owned.extend(self.specs.iter().cloned());
        Plan::owned(&self.root, owned).reading(self.reading)
    }

    fn located(mut self, hidden: Option<&InRepository>) -> Step<Self> {
        (self.specs, self.reading) = pathspecs(hidden, ["."]);
        match self.what {
            Everything::Stage => {
                let plan = self.here(&["add", "-A"]);
                self.then(Doing::Done, plan)
            }
            Everything::Unstage => {
                let plan = head(&self.root);
                self.then(Doing::Born, plan)
            }
            Everything::Discard { .. } => {
                let plan = self.here(&["diff", "--quiet"]);
                self.then(Doing::Differs, plan)
            }
        }
    }

    fn untracked(self) -> Step<Self> {
        let plan = self.here(&[
            "ls-files",
            "--others",
            "--exclude-standard",
            "--directory",
            "-z",
        ]);
        self.then(Doing::Untracked, plan)
    }

    /// The untracked names listed, none in a hidden folder, each without its folder's `/`.
    fn names(&self, answer: &Answer) -> Vec<String> {
        let text = answer.text();
        (text.split('\0'))
            .map(|name| name.trim_end_matches('/'))
            .filter(|name| !name.is_empty() && !self.hide.covers(&self.root, name))
            .map(str::to_owned)
            .collect()
    }
}

impl Op for Whole {
    /// The untracked files and folders left for the trash; none unless a discard was asked to
    /// trash them.
    type Output = Vec<String>;

    fn ran(self, answer: Answer) -> Step<Self> {
        match self.state {
            Doing::Top => {
                let hidden = located(&self.hide, &answer);
                self.located(hidden.as_ref())
            }
            Doing::Born => match head_commit(&answer) {
                Err(error) => Step::Done(Err(error)),
                Ok(Some(_)) => {
                    let plan = self.here(&["reset", "-q"]);
                    self.then(Doing::Done, plan)
                }
                Ok(None) => {
                    let plan = self.here(&["rm", "--cached", "-r", "-q", "--ignore-unmatch"]);
                    self.then(Doing::Done, plan)
                }
            },
            // `diff --quiet` exits 1 when something differs.
            Doing::Differs if answer.exited(1) => {
                let plan = self.here(&["restore", "--worktree"]);
                self.then(Doing::Restored, plan)
            }
            Doing::Differs | Doing::Restored => match check(&answer) {
                Err(error) => Step::Done(Err(error)),
                Ok(()) => self.untracked(),
            },
            Doing::Untracked => {
                if let Err(error) = check(&answer) {
                    return Step::Done(Err(error));
                }
                let names = self.names(&answer);
                let trash = matches!(self.what, Everything::Discard { trash: true });
                if trash {
                    return Step::Done(Ok(names));
                }
                if names.is_empty() {
                    return Step::Done(Ok(Vec::new()));
                }
                let plan = self.here(&["clean", "-f", "-d", "-q"]);
                self.then(Doing::Done, plan)
            }
            Doing::Done => Step::Done(check(&answer).map(|()| Vec::new())),
        }
    }
}
