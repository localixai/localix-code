//! `_ai.localix/git/*` params read into the folder and the [`GitOp`] they ask: each method's
//! params by its contract type, and the rules no type holds alone checked here (paths or `all`,
//! one of the two; a new commit has a message).

use localixd_contracts::acp::Error;
use localixd_contracts::ext::files::{InRoot, Root};
use localixd_contracts::ext::git::PatchOf;
use localixd_contracts::ext::git::{
    GitApplyParams, GitCheckoutParams, GitCommitParams, GitDiffParams, GitDiscardParams,
    GitLogParams, GitPatchParams, GitPathsParams, GitShowParams, GitStatusParams,
};
use serde_json::Value;

use crate::io::{GitMaking, GitOp, GitPaths};
use crate::route::params;

/// A call's params read: the folder it names and what it asks, or why they do not read.
pub(super) type Read = Result<(Root, GitOp), Error>;

/// Every method of the family, as the table names it.
const METHODS: [&str; 19] = [
    "_ai.localix/git/status",
    "_ai.localix/git/diff",
    "_ai.localix/git/branches",
    "_ai.localix/git/log",
    "_ai.localix/git/stage",
    "_ai.localix/git/unstage",
    "_ai.localix/git/commit",
    "_ai.localix/git/checkout",
    "_ai.localix/git/discard",
    "_ai.localix/git/apply",
    "_ai.localix/git/uncommit",
    "_ai.localix/git/branch",
    "_ai.localix/git/fetch",
    "_ai.localix/git/pull",
    "_ai.localix/git/push",
    "_ai.localix/git/init",
    "_ai.localix/git/patch",
    "_ai.localix/git/show",
    "_ai.localix/git/repositories",
];

/// The method as the family's own name for it, and its params read; none for another family's.
pub(super) fn parsed(method: &str, given: Value) -> Option<(&'static str, Read)> {
    let name = METHODS.into_iter().find(|name| *name == method)?;
    Some((name, read(name, given)))
}

fn read(method: &str, given: Value) -> Result<(Root, GitOp), Error> {
    let bare = |op: GitOp| move |p: InRoot| (p.root, op);
    match method {
        "_ai.localix/git/status" => params(given).map(|p: GitStatusParams| {
            let op = GitOp::Status {
                counts: p.counts,
                ignored: p.ignored,
            };
            (p.root, op)
        }),
        "_ai.localix/git/diff" => params(given).map(|p: GitDiffParams| {
            let op = GitOp::Diff {
                path: p.path,
                staged: p.staged,
                whole: p.whole,
                from: p.from,
            };
            (p.root, op)
        }),
        "_ai.localix/git/branches" => params(given).map(bare(GitOp::Branches)),
        "_ai.localix/git/log" => params(given).map(|p: GitLogParams| {
            let op = GitOp::Log {
                skip: p.skip,
                limit: p.limit,
                base: p.base,
            };
            (p.root, op)
        }),
        "_ai.localix/git/stage" => params(given)
            .and_then(|p: GitPathsParams| Ok((p.root, GitOp::Stage(which(p.paths, p.all)?)))),
        "_ai.localix/git/unstage" => params(given)
            .and_then(|p: GitPathsParams| Ok((p.root, GitOp::Unstage(which(p.paths, p.all)?)))),
        "_ai.localix/git/commit" => params(given).and_then(commit),
        "_ai.localix/git/checkout" => {
            params(given).map(|p: GitCheckoutParams| (p.root, GitOp::Checkout(p.branch)))
        }
        "_ai.localix/git/discard" => params(given).and_then(|p: GitDiscardParams| {
            let op = GitOp::Discard {
                paths: which(p.paths, p.all)?,
                trash: p.trash,
            };
            Ok((p.root, op))
        }),
        "_ai.localix/git/apply" => params(given).map(|p: GitApplyParams| {
            let op = GitOp::Apply {
                path: p.path,
                from: p.from,
                action: p.action,
                block: p.block,
            };
            (p.root, op)
        }),
        "_ai.localix/git/uncommit" => params(given).map(bare(GitOp::Uncommit)),
        "_ai.localix/git/branch" => {
            params(given).map(|p: GitCheckoutParams| (p.root, GitOp::Branch(p.branch)))
        }
        "_ai.localix/git/fetch" => params(given).map(bare(GitOp::Fetch)),
        "_ai.localix/git/pull" => params(given).map(bare(GitOp::Pull)),
        "_ai.localix/git/push" => params(given).map(bare(GitOp::Push)),
        "_ai.localix/git/init" => params(given).map(bare(GitOp::Init)),
        "_ai.localix/git/patch" => params(given).and_then(|p: GitPatchParams| {
            let of = match (p.staged, p.base) {
                (false, None) => PatchOf::WorkTree,
                (true, None) => PatchOf::Staged,
                (false, Some(since)) => PatchOf::Since(since),
                (true, Some(_)) => {
                    return Err(
                        Error::invalid_params().data("a patch is staged or since a base, not both")
                    );
                }
            };
            Ok((p.root, GitOp::Patch(of)))
        }),
        "_ai.localix/git/show" => {
            params(given).map(|p: GitShowParams| (p.root, GitOp::Show(p.commit)))
        }
        "_ai.localix/git/repositories" => params(given).map(bare(GitOp::Repositories)),
        _ => Err(Error::method_not_found()),
    }
}

/// Paths or everything, one of the two.
fn which(
    paths: Option<Vec<localixd_contracts::ext::files::EntryPath>>,
    all: bool,
) -> Result<GitPaths, Error> {
    match (paths, all) {
        (Some(paths), false) => Ok(GitPaths::Some(paths)),
        (None, true) => Ok(GitPaths::All),
        (Some(_), true) | (None, false) => {
            Err(Error::invalid_params().data("name paths or all, one of the two"))
        }
    }
}

/// A new commit has a message; an amend keeps its own without one.
fn commit(p: GitCommitParams) -> Result<(Root, GitOp), Error> {
    let making = match (p.amend, p.message) {
        (true, message) => GitMaking::Amend(message),
        (false, Some(message)) => GitMaking::New(message),
        (false, None) => {
            return Err(Error::invalid_params().data("a new commit has a message"));
        }
    };
    Ok((p.root, GitOp::Commit { making, all: p.all }))
}
