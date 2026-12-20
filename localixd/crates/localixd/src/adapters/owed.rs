//! An answer a task owes the core (LXD-048): a task that reads or runs git for an ask holds the
//! answer that says it failed, and pays it off by mailing its own answer. Ended without paying
//! (it panicked, or was stopped), the failure goes to the core in its place, so the request that
//! waits on the ask is answered and never held forever.

use localixd_core::Input;
use tokio::sync::mpsc::error::TrySendError;

use super::Mailbox;
use crate::shell::Mail;

/// The failure owed until the task answers.
pub(super) struct Owed {
    mailbox: Mailbox,
    failed: Option<Input>,
}

impl Owed {
    /// Holds `failed` for the ask a task about to start answers.
    pub(super) const fn new(mailbox: Mailbox, failed: Input) -> Self {
        Self {
            mailbox,
            failed: Some(failed),
        }
    }

    /// The task answered: nothing is owed.
    pub(super) fn paid(mut self) {
        self.failed = None;
    }
}

impl Drop for Owed {
    fn drop(&mut self) {
        let Some(failed) = self.failed.take() else {
            return;
        };
        // A drop cannot wait: a full mailbox takes the failure from a task of its own, while the
        // runtime still runs one (at shutdown nobody waits for the answer any more).
        if let Err(TrySendError::Full(mail)) = self.mailbox.try_send(Mail::Input(failed))
            && let Ok(runtime) = tokio::runtime::Handle::try_current()
        {
            let mailbox = self.mailbox.clone();
            drop(runtime.spawn(async move { drop(mailbox.send(mail).await) }));
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::panic, reason = "test code")]

    use super::*;
    use localixd_contracts::frame::AskId;
    use localixd_core::{GitAnswer, Input};
    use tokio::sync::mpsc;

    #[tokio::test]
    async fn a_task_that_panics_before_it_answers_leaves_its_failure() {
        let (mailbox, mut mail) = mpsc::channel(4);
        let failed = || Input::Git(AskId::new(7), GitAnswer::failed("the task ended"));
        let owed = Owed::new(mailbox, failed());
        let task = tokio::spawn(async move {
            let _owed = owed;
            panic!("a bug in the task");
        });
        assert!(task.await.unwrap_err().is_panic());
        match mail.recv().await {
            Some(Mail::Input(input)) => assert_eq!(format!("{input:?}"), format!("{:?}", failed())),
            other => panic!("no failure came: {other:?}"),
        }
    }

    #[tokio::test]
    async fn a_task_that_answered_owes_nothing() {
        let (mailbox, mut mail) = mpsc::channel(4);
        let owed = Owed::new(mailbox, Input::Git(AskId::new(7), GitAnswer::failed("x")));
        owed.paid();
        assert!(mail.try_recv().is_err());
    }
}
