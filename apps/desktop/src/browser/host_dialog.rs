//! The window's dialog (dialog.rs) on the event loop: a question is asked in it while the window
//! is on screen, and as the system asks otherwise; and the person's answer is carried to
//! whoever waits.

use std::sync::mpsc::SyncSender;

use super::super::Cmd;
use super::On;
use crate::browser::dialog::Answer;
use crate::browser::{Confirm, dialog, platform};
use crate::kind::{Given, Question};

impl On<'_> {
    /// `question` asked of the person; `reply` takes whether they went on.
    pub(super) fn confirm(&mut self, question: &Confirm, reply: SyncSender<bool>) {
        self.choose(question, move |answer| {
            let _ = reply.send(answer.yes());
        });
    }

    /// `question` asked of the person, in the window's dialog while it is on screen and as the
    /// system asks otherwise; `done` takes which of its buttons they chose.
    pub(super) fn choose(&mut self, question: &Confirm, done: impl FnOnce(Answer) + 'static) {
        match self.deck.as_ref() {
            Some(open) if open.dialogs() => {
                dialog::ask(dialog::Dialog::question(question), |answer, _| done(answer));
                open.refresh(self.shared);
            }
            open => platform::confirm(question, open.map(|open| &open.frame.native), done),
        }
    }

    /// A tab's `question` asked of the person; `reply` takes what they gave when they went on.
    /// With the window away it is asked as the system asks, which has no fields: what the
    /// question needs is then missing, and whoever asked says so.
    pub(super) fn question(&mut self, question: &Question, reply: SyncSender<Option<Given>>) {
        let done = move |answer: Answer, given: &Given| {
            let _ = reply.send(answer.yes().then(|| given.clone()));
        };
        match self.deck.as_ref() {
            Some(open) if open.dialogs() => {
                dialog::ask(dialog::Dialog::asking(question), done);
                open.refresh(self.shared);
            }
            open => {
                let plain = Confirm {
                    title: question.title.clone(),
                    detail: [question.detail.as_str()]
                        .into_iter()
                        .chain(question.points.iter().map(String::as_str))
                        .filter(|line| !line.is_empty())
                        .collect::<Vec<_>>()
                        .join("\n"),
                    yes: question.yes.clone(),
                    other: None,
                };
                let done = move |answer| done(answer, &Given::new());
                platform::confirm(&plain, open.map(|open| &open.frame.native), done);
            }
        }
    }

    /// The person answered the dialog shown: whoever waited is told, every window draws what is
    /// up now, and the keys go back to the tab shown.
    pub(super) fn dialog_answered(&mut self, answer: Answer, given: &Given) {
        dialog::answer(answer, given);
        let _ = self.proxy.send_event(Cmd::Strip);
        if let Some(open) = self.deck.as_ref() {
            open.refresh(self.shared);
            open.focus_shown();
        }
    }
}
