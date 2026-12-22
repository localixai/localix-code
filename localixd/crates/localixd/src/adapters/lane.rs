//! A lane of its own into the shell for what one kind of program says: the harnesses, the
//! terminals. A harness in the middle of a turn, or a program that floods its terminal, says far
//! more than a person asks; were it all to share the mailbox, a client's request would wait
//! behind hundreds of its messages. The shell takes the lanes and the mailbox in turn, so a
//! request waits behind a message or two, and a program that outpaces the core waits itself (S6).

use tokio::sync::mpsc;

use super::{Accepted, Mailbox};
use crate::shell::Mail;

/// How much of what one kind of program says waits for the core before the program waits.
const LANE: usize = 256;

/// One lane: where its programs post, and what they posted.
pub(super) struct Lane {
    pub(super) post: Mailbox,
    mail: mpsc::Receiver<Mail<Accepted>>,
}

impl Lane {
    pub(super) fn new() -> Self {
        let (post, mail) = mpsc::channel(LANE);
        Self { post, mail }
    }

    /// The next mail; pending while there is none. Safe to drop at any await.
    pub(super) async fn next(&mut self) -> Mail<Accepted> {
        match self.mail.recv().await {
            Some(mail) => mail,
            // It holds a sender itself, so it never closes.
            None => std::future::pending().await,
        }
    }
}
