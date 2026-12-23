//! A folder's repository: the `_ai.localix/git/*` methods. A call's root is read first as the
//! machine has it (S2, `ReadCall::Folder`: the folder access decided on, else refused), then the shell drives `localixd-git`'s operation for it
//! over the person's own git (`Effect::Git`) and its answer or refusal is said in ACP's codes
//! (`said.rs`). Nothing is read on a timer: a client reads again when
//! `_ai.localix/files/changed` says the repository changed.

mod parse;
mod said;

use localixd_contracts::acp::Error;
use localixd_contracts::ext::files::Root;
use localixd_contracts::ext::git::GitCommitResult;
use serde_json::{Value, json};

use crate::access::touches::{Touched, Touches};
use crate::folder::{real_root, same_folder};
use crate::io::{GitAnswer, GitCall, GitDone, GitOp, ReadAnswer, ReadCall};
use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::route::{Family, Parsed, given};
use crate::{ConnId, HarnessConn, World};

/// A `_ai.localix/git/*` call: its method, the folder it names and what it asks.
#[derive(Debug, PartialEq)]
pub struct Call {
    method: &'static str,
    root: Root,
    op: GitOp,
}

impl Family for Call {
    fn parse(method: &str, params: Value) -> Parsed<Self> {
        let params = given(params);
        match parse::parsed(method, params.clone()) {
            None => Parsed::Other(params),
            Some((method, read)) => Parsed::Mine(read.map(|(root, op)| Self { method, root, op })),
        }
    }

    fn method(&self) -> &'static str {
        self.method
    }
}

impl Touches for Call {
    fn touches(&self) -> Touched<'_> {
        Touched::root(self.root.as_str())
    }

    fn decided(&mut self, folder: String) -> Result<(), Error> {
        self.root = real_root(folder)?;
        Ok(())
    }
}

/// What the git family waits for.
#[derive(Debug, Clone, PartialEq)]
pub enum Waiting {
    /// The root's real path, before git is asked.
    Root {
        /// Who asked.
        from: Caller,
        /// The root as the call named it.
        root: String,
        /// What git is asked then.
        op: GitOp,
    },
    /// Git's answer.
    Ran(Caller),
}

/// The git family's machine: it keeps nothing between calls.
#[derive(Debug, Default)]
pub struct Git;

impl Git {
    fn rooted(world: &mut World, from: Caller, real: String, op: GitOp) {
        let root = match real_root(real) {
            Ok(root) => root,
            Err(error) => return world.answer(from.conn, from.req, Err(error)),
        };
        let waiting = machine::Waiting::Git(Waiting::Ran(from));
        world.git(GitCall { root, op }, waiting);
    }
}

impl Machine for Git {
    type Call = Call;
    type Note = machine::Unfilled;
    type Waiting = Waiting;
    type Due = machine::Unfilled;
    type HarnessCall = machine::Unfilled;
    type HarnessNote = machine::Unfilled;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        let root = call.root.as_str().to_owned();
        let waiting = machine::Waiting::Git(Waiting::Root {
            from,
            root: root.clone(),
            op: call.op,
        });
        world.read(ReadCall::Folder(root), waiting);
    }

    fn note(&mut self, _world: &mut World, _conn: ConnId, _note: machine::Unfilled) {}

    fn harness_call(&mut self, _world: &mut World, _from: HarnessCaller, _: machine::Unfilled) {}

    fn harness_note(&mut self, _world: &mut World, _conn: HarnessConn, _: machine::Unfilled) {}

    fn answered(&mut self, world: &mut World, waiting: Waiting, reply: Reply) {
        let other = || Error::internal_error().data("an answer of another kind");
        match (waiting, reply) {
            (Waiting::Root { from, root, op }, Reply::Read(ReadAnswer::Folder(read))) => {
                match same_folder(&root, read) {
                    Ok(folder) => Self::rooted(world, from, folder, op),
                    Err(error) => world.answer(from.conn, from.req, Err(error)),
                }
            }
            (Waiting::Ran(from), Reply::Git(GitAnswer::Ended(ended))) => {
                let answer = match ended {
                    Ok(GitDone::Status(result)) => world.written(&result),
                    Ok(GitDone::Diff(result)) => world.written(&result),
                    Ok(GitDone::Branches(result)) => world.written(&result),
                    Ok(GitDone::Log(result)) => world.written(&result),
                    Ok(GitDone::Patch(result)) => world.written(&result),
                    Ok(GitDone::Show(result)) => world.written(&result),
                    Ok(GitDone::Repositories(result)) => world.written(&result),
                    Ok(GitDone::Changed) => Ok(json!({}).into()),
                    Ok(GitDone::Committed(commit)) => {
                        world.written(&GitCommitResult { commit, meta: None })
                    }
                    Err(failure) => Err(said::git_failure(&failure)),
                };
                world.answer_written(from.conn, from.req, answer);
            }
            (Waiting::Root { from, .. } | Waiting::Ran(from), Reply::Rpc(Err(error))) => {
                world.answer(from.conn, from.req, Err(error));
            }
            (Waiting::Root { from, .. } | Waiting::Ran(from), _) => {
                world.answer(from.conn, from.req, Err(other()));
            }
        }
    }

    fn due(&mut self, _world: &mut World, _due: machine::Unfilled) {}

    fn event(&mut self, _world: &mut World, _event: &machine::Event) {}

    fn closed(&mut self, _world: &mut World, _conn: ConnId) {}
}
