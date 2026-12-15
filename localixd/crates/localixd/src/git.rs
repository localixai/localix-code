//! The shell's half of `_ai.localix/git/*`: a [`GitCall`] carried out by starting `localixd-git`'s
//! operation for its [`GitOp`], running each [`Plan`] it names with `localixd-process` (literal
//! argv and the plan's environment alone, S3; its limit and its one deadline, E5) and handing back
//! each [`Answer`], until it ends. What it ended with is mailed to the core as [`Input::Git`].

use std::collections::BTreeMap;
use std::ffi::{OsStr, OsString};
use std::io;
use std::path::{Path, PathBuf};

use localixd_os::{Places as _, Tools as _};
use std::sync::Arc;

use localixd_contracts::ext::files::{EntryPath, Root};
use localixd_contracts::ext::git::{GitErrorKind, GitRefusal, GitStatusResult};
use localixd_contracts::frame::AskId;
use localixd_core::{GitAnswer, GitCall, GitDone, GitFailure, GitMaking, GitOp, GitPaths, Input};
use localixd_git::{
    Answer, Apply, Asking, Branches, Checkout, Commit, Diff, Discard, Everything, Exit as GitExit,
    GitError, GitPath, Hide, Log, Making, Once, Op, Parts, Patch, Plan, Reach, Remote, Said, Show,
    Shown, Stage, Step, Uncommit, Unstage, Whole, joined, status,
};
use localixd_process::{Ended, Exit, ProcessError, Program, Run};

mod repositories;

use crate::adapters::Mailbox;
use crate::shell::Mail;

/// How much of the end of git's error output is kept: a refusal quotes its last six lines and a
/// failed read its first 300 characters (`localixd-git`'s `error.rs`), so whole for every message
/// git writes in practice; a hook that writes more is quoted by its end, where its verdict is.
const ERROR_BYTES: usize = 64 * 1024;

/// What every git call of this daemon is run with, built once at the shell's start: the folders
/// no call reaches and the daemon's environment, each plan's base (`Plan::environment`). Cheap to
/// clone: each call's task keeps one.
#[derive(Debug, Clone)]
pub struct GitShell {
    hide: Hide,
    base: Arc<[(OsString, OsString)]>,
    /// The file git is run as (`localixd_os::Tools::git`), found once.
    program: Arc<OsStr>,
    /// The person's home by its real path (`boot::person_home`), which a look for repositories
    /// never goes below; set as git is served (`Adapters::serve_git`).
    pub(crate) person: Option<Arc<Path>>,
}

impl GitShell {
    /// Git for a daemon whose own folder is `home` and whose environment is `env`.
    ///
    /// The whole of `home` is hidden, by its real path: the folder itself covers every entry, made
    /// now or later, with no read of its entries at each call. (Its entries and the folder hide the
    /// same files: the core's gate already refuses a root in the daemon's own folder, so a
    /// repository that holds the folder is the only one it touches.)
    #[must_use]
    pub fn new(home: &Path, env: &BTreeMap<String, String>) -> Self {
        let home = real_path(home).to_string_lossy().into_owned();
        Self {
            hide: Hide::new([home], crate::access::paths()),
            base: env
                .iter()
                .map(|(name, value)| (OsString::from(name), OsString::from(value)))
                .collect(),
            program: localixd_os::Native::git(env).into(),
            person: None,
        }
    }

    /// The daemon's environment every git run starts from (`localixd_git::environment`).
    #[must_use]
    pub fn base(&self) -> Arc<[(OsString, OsString)]> {
        Arc::clone(&self.base)
    }

    /// Carries out `call` to its end: what it ended with, or why not.
    pub async fn call(&self, call: GitCall) -> GitAnswer {
        GitAnswer::Ended(self.ended(&call.root, call.op).await)
    }

    async fn ended(&self, root: &Root, op: GitOp) -> Result<GitDone, GitFailure> {
        let hide = &self.hide;
        match op {
            GitOp::Status { counts, ignored } => self
                .status(status(root, hide, Asking { counts, ignored }))
                .await
                .map(|status| GitDone::Status(Box::new(status))),
            GitOp::Diff {
                path,
                staged,
                whole,
                from,
            } => {
                self.diff(
                    root,
                    &path,
                    Shown {
                        staged,
                        whole,
                        from,
                    },
                )
                .await
            }
            GitOp::Branches => self
                .drive(Branches::start(root))
                .await
                .map(GitDone::Branches),
            GitOp::Log { skip, limit, base } => self
                .drive(Log::start(root, skip, limit, base))
                .await
                .map(GitDone::Log),
            GitOp::Stage(GitPaths::Some(paths)) => {
                self.changed(Stage::start(root, &git_paths(&paths), hide))
                    .await
            }
            GitOp::Unstage(GitPaths::Some(paths)) => {
                self.changed(Unstage::start(root, &git_paths(&paths), hide))
                    .await
            }
            GitOp::Stage(GitPaths::All) => self.whole(root, Everything::Stage).await,
            GitOp::Unstage(GitPaths::All) => self.whole(root, Everything::Unstage).await,
            GitOp::Commit { making, all } => self.commit(root, making, all).await,
            GitOp::Checkout(branch) => self.changed(Checkout::start(root, &branch)).await,
            GitOp::Discard { paths, trash } => self.discard(root, paths, trash).await,
            GitOp::Apply {
                path,
                from,
                action,
                block,
            } => {
                let start = Apply::start(root, (&path, from.as_ref()), action, block, hide);
                self.changed(start).await
            }
            GitOp::Uncommit => self.changed(Uncommit::start(root)).await,
            GitOp::Branch(name) => self.changed(Once::branch(root, &name)).await,
            GitOp::Init => self.changed(Once::init(root)).await,
            GitOp::Fetch => self.changed(Remote::start(root, Reach::Fetch)).await,
            GitOp::Pull => self.changed(Remote::start(root, Reach::Pull)).await,
            GitOp::Push => self.changed(Remote::start(root, Reach::Push)).await,
            GitOp::Patch(of) => self
                .drive(Patch::start(root, of, hide))
                .await
                .map(GitDone::Patch),
            GitOp::Show(commit) => self
                .drive(Show::start(root, &commit, hide))
                .await
                .map(GitDone::Show),
            GitOp::Repositories => Ok(GitDone::Repositories(
                repositories::under(root, hide, self.person.clone()).await,
            )),
        }
    }

    async fn diff(
        &self,
        root: &Root,
        path: &EntryPath,
        shown: Shown,
    ) -> Result<GitDone, GitFailure> {
        let start = Diff::start(root, path, shown, &self.hide);
        self.drive(start).await.map(GitDone::Diff)
    }

    async fn commit(
        &self,
        root: &Root,
        making: GitMaking,
        all: bool,
    ) -> Result<GitDone, GitFailure> {
        let making = match making {
            GitMaking::New(message) => Making::New(message),
            GitMaking::Amend(message) => Making::Amend(message),
        };
        let start = Commit::start(root, making, all, &self.hide);
        self.drive(start).await.map(GitDone::Committed)
    }

    /// Everything under the folder staged or unstaged.
    async fn whole(&self, root: &Root, what: Everything) -> Result<GitDone, GitFailure> {
        self.drive(Whole::start(root, what, &self.hide)).await?;
        Ok(GitDone::Changed)
    }

    /// A discard, then the untracked files it left moved to the trash.
    async fn discard(
        &self,
        root: &Root,
        paths: GitPaths,
        trash: bool,
    ) -> Result<GitDone, GitFailure> {
        let hide = &self.hide;
        let left = match paths {
            GitPaths::Some(paths) => {
                self.drive(Discard::start(root, &git_paths(&paths), trash, hide))
                    .await?
            }
            GitPaths::All => {
                self.drive(Whole::start(root, Everything::Discard { trash }, hide))
                    .await?
            }
        };
        trashed(root, left).await?;
        Ok(GitDone::Changed)
    }

    /// A change with nothing to answer, driven to its end.
    async fn changed<O: Op<Output = ()>>(&self, step: Step<O>) -> Result<GitDone, GitFailure> {
        self.drive(step).await?;
        Ok(GitDone::Changed)
    }

    /// A status's parts run side by side, then joined: as long as the slowest part takes.
    async fn status(&self, parts: Parts) -> Result<GitStatusResult, GitFailure> {
        let Parts {
            files,
            staged,
            changed,
            ignored,
            underway,
            pushing,
        } = parts;
        let (files, staged, changed, ignored, underway, pushing) = futures::join!(
            self.drive(files),
            self.asked(staged),
            self.asked(changed),
            self.asked(ignored),
            self.drive(underway),
            self.drive(pushing),
        );
        Ok(joined(Said {
            files: files?,
            staged: staged?,
            changed: changed?,
            ignored: ignored?,
            underway: underway?,
            pushing: pushing?,
        }))
    }

    /// A part driven when it was asked for.
    async fn asked<O: Op>(&self, step: Option<Step<O>>) -> Result<Option<O::Output>, GitFailure> {
        match step {
            Some(step) => self.drive(step).await.map(Some),
            None => Ok(None),
        }
    }

    /// `localixd_git::drive` written around awaits: each run named, run, its answer handed back.
    async fn drive<O: Op>(&self, mut step: Step<O>) -> Result<O::Output, GitFailure> {
        loop {
            match step {
                Step::Run(plan, op) => step = op.ran(self.run(&plan).await?),
                Step::Done(result) => return result.map_err(failure),
            }
        }
    }

    /// One plan run as it says; a git that cannot be started fails the call.
    async fn run(&self, plan: &Plan) -> Result<Answer, GitFailure> {
        let program = Program::new(&*self.program)
            .args(plan.args())
            .env(plan.environment(&self.base));
        let mut run = Run::new(program)
            .limit(plan.limit())
            .errors(ERROR_BYTES)
            .deadline(plan.deadline());
        if let Some(input) = plan.input() {
            run = run.input(input.to_vec());
        }
        let output = localixd_process::run(&run)
            .await
            .map_err(|error| started(&error))?;
        let exit = match output.ended {
            Ended::Exit(Exit::Code(code)) => GitExit::Code(code),
            Ended::Exit(Exit::Killed(_)) | Ended::TimedOut => GitExit::Stopped,
        };
        Ok(Answer {
            exit,
            out: output.stdout,
            err: output.stderr,
            cut: output.cut,
        })
    }
}

/// Runs `call` and mails the core what it ended with; `None` when the shell was not given its
/// git (`Adapters::serve_git`), which fails the call rather than run git hiding nothing.
pub async fn git(mailbox: Mailbox, ask: AskId, shell: Option<GitShell>, call: GitCall) {
    let answer = match shell {
        Some(shell) => shell.call(call).await,
        None => GitAnswer::Ended(Err(GitFailure::Failed(
            "the daemon's git is not set up".to_owned(),
        ))),
    };
    drop(mailbox.send(Mail::Input(Input::Git(ask, answer))).await);
}

/// The untracked files a discard left for the trash, moved there; the first that will not go
/// fails the call, naming it.
/// Done on a blocking thread (async-spawn-blocking).
async fn trashed(root: &Root, left: Vec<String>) -> Result<(), GitFailure> {
    if left.is_empty() {
        return Ok(());
    }
    let root = PathBuf::from(root.as_str());
    let moved = tokio::task::spawn_blocking(move || {
        let env = localixd_os::Native::environment();
        for name in left {
            localixd_fs::entries::trash_entry(&root.join(&name), &env)
                .map_err(|error| format!("{name} not moved to the trash: {error}"))?;
        }
        Ok(())
    })
    .await;
    match moved {
        Ok(done) => done.map_err(GitFailure::Failed),
        Err(error) => Err(GitFailure::Failed(error.to_string())),
    }
}

/// The paths a change names, as git is given them.
fn git_paths(paths: &[EntryPath]) -> Vec<GitPath> {
    paths.iter().map(GitPath::from).collect()
}

/// The failure of a git that did not run: one not installed where the daemon looks is
/// refused as such, so a client can say so.
fn started(error: &ProcessError) -> GitFailure {
    if let ProcessError::Start { source, .. } = error
        && source.kind() == io::ErrorKind::NotFound
    {
        return GitFailure::Refused(GitRefusal {
            kind: GitErrorKind::NoGit.into(),
            message: "git is not installed where localixd looks for it".to_owned(),
            paths: None,
            output: None,
        });
    }
    GitFailure::Failed(error.to_string())
}

/// The core's failure for an operation's error.
fn failure(error: GitError) -> GitFailure {
    match error {
        GitError::Refused(refusal) => GitFailure::Refused(refusal),
        GitError::Hidden { path } => GitFailure::Hidden { path },
        failed @ GitError::Failed { .. } => GitFailure::Failed(failed.to_string()),
    }
}

/// A path's real form: its own when it exists, else its nearest existing parent's with the rest, so
/// a home not made yet is hidden where it will be.
fn real_path(path: &Path) -> PathBuf {
    if let Ok(real) = localixd_os::Native::real(path) {
        return real;
    }
    match (path.parent(), path.file_name()) {
        (Some(parent), Some(name)) if parent != path => real_path(parent).join(name),
        _ => path.to_path_buf(),
    }
}
