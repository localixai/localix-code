//! The core's reads of this machine and its git runs, each on a task of its own (`crate::reads`,
//! `crate::git`) that owes its ask an answer (`owed.rs`): one that ends without giving it (it
//! panicked, or was stopped) answers with its failure instead, so no request waits forever
//! (LXD-048).

use localixd_contracts::frame::AskId;
use localixd_core::{GitAnswer, GitCall, Input, ReadCall};

use super::Adapters;
use super::owed::Owed;

/// What a task says when it ended without its answer.
const ENDED: &str = "the task carrying it out ended before it answered";

impl Adapters {
    /// Reads what `call` asks on a task of its own.
    pub(super) fn read(&mut self, ask: AskId, call: ReadCall) {
        let owed = Owed::new(self.mailbox.clone(), Input::Read(ask, call.failed(ENDED)));
        let read = crate::reads::read(
            self.mailbox.clone(),
            self.files.clone(),
            self.catalog.clone(),
            self.itself.clone(),
            ask,
            call,
        );
        self.tasks.spawn(async move {
            read.await;
            owed.paid();
        });
    }

    /// Runs git as `call` asks on a task of its own.
    pub(super) fn git(&mut self, ask: AskId, call: GitCall) {
        let owed = Owed::new(
            self.mailbox.clone(),
            Input::Git(ask, GitAnswer::failed(ENDED)),
        );
        let git = crate::git::git(self.mailbox.clone(), ask, self.git.clone(), call);
        self.tasks.spawn(async move {
            git.await;
            owed.paid();
        });
    }
}
