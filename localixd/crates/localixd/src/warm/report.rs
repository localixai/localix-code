//! A warm-up's report to the core: every step and where it stands, sent whole each time one moves
//! (`Input::Preparing`), so every client can show it as it goes. A warm-up with nothing to do
//! sends nothing; one that sent anything ends with its steps `done`.

use localixd_contracts::ext::harnesses::{
    HarnessesPreparing, PreparingKind, PreparingState, PreparingStep,
};
use localixd_contracts::ids::HarnessId;
use localixd_contracts::wire::Count;
use localixd_core::Input;

use crate::adapters::Mailbox;
use crate::progress::Progress;
use crate::shell::Mail;

/// The steps of one warm-up, and where they go.
pub(crate) struct Report<'a> {
    mailbox: &'a Mailbox,
    steps: Vec<PreparingStep>,
    sent: bool,
}

impl<'a> Report<'a> {
    pub(crate) const fn new(mailbox: &'a Mailbox) -> Self {
        Self {
            mailbox,
            steps: Vec::new(),
            sent: false,
        }
    }

    /// A step added, waiting; its place.
    pub(crate) fn add(
        &mut self,
        kind: PreparingKind,
        harness: Option<HarnessId>,
        name: Option<String>,
        version: Option<String>,
    ) -> usize {
        self.steps.push(PreparingStep {
            kind: kind.into(),
            harness,
            name,
            version,
            state: PreparingState::Waiting.into(),
            error: None,
            received: None,
            size: None,
        });
        self.steps.len() - 1
    }

    /// Step `at` runs now.
    pub(crate) async fn run(&mut self, at: usize) {
        self.set(at, PreparingState::Running, None).await;
    }

    /// Runs `work` as step `at`, telling what it downloads as `progress` counts it.
    pub(crate) async fn counted<T>(
        &mut self,
        at: usize,
        progress: &Progress,
        mut work: impl Future<Output = T> + Unpin,
    ) -> T {
        let mut counting = progress.counting();
        loop {
            tokio::select! {
                biased;
                ended = &mut work => return ended,
                bytes = counting.news() => self.count(at, bytes).await,
            }
        }
    }

    /// Step `at` is at `received` bytes, of `size` once it is known.
    async fn count(&mut self, at: usize, (received, size): (u64, Option<u64>)) {
        if let Some(step) = self.steps.get_mut(at) {
            step.received = Some(Count::capped(received));
            step.size = size.map(Count::capped);
            self.send(false).await;
        }
    }

    /// Step `at` ended, well or with why not.
    pub(crate) async fn end(&mut self, at: usize, ended: Result<(), String>) {
        match ended {
            Ok(()) => self.set(at, PreparingState::Done, None).await,
            Err(why) => self.set(at, PreparingState::Failed, Some(why)).await,
        }
    }

    /// Every step still waiting fails with `why`.
    pub(crate) fn fail_waiting(&mut self, why: &str) {
        for step in &mut self.steps {
            if step.state == PreparingState::Waiting {
                step.state = PreparingState::Failed.into();
                step.error = Some(why.to_owned());
            }
        }
    }

    /// The steps sent once more, ended, when any was sent.
    pub(crate) async fn finish(&mut self) {
        if self.sent {
            self.send(true).await;
        }
    }

    async fn set(&mut self, at: usize, state: PreparingState, error: Option<String>) {
        if let Some(step) = self.steps.get_mut(at) {
            step.state = state.into();
            step.error = error;
            (step.received, step.size) = (None, None);
        }
        self.send(false).await;
    }

    async fn send(&mut self, done: bool) {
        self.sent = true;
        let report = HarnessesPreparing {
            steps: self.steps.clone(),
            done,
        };
        drop(
            self.mailbox
                .send(Mail::Input(Input::Preparing(report)))
                .await,
        );
    }
}

#[cfg(test)]
mod tests {
    use tokio::sync::mpsc;

    use std::time::Duration;

    use super::*;
    use crate::adapters::Accepted;

    /// What was told: each report's one step, its state and its bytes.
    async fn told(
        mut mail: mpsc::Receiver<Mail<Accepted>>,
    ) -> Vec<(PreparingState, Option<u64>, Option<u64>)> {
        let mut told = Vec::new();
        while let Some(Mail::Input(Input::Preparing(report))) = mail.recv().await {
            let step = &report.steps[0];
            told.push((
                step.state.get().unwrap(),
                step.received.map(Count::get),
                step.size.map(Count::get),
            ));
        }
        told
    }

    #[tokio::test(start_paused = true)]
    async fn bytes_are_told_as_they_move_four_times_a_second_at_most_the_newest_alone() {
        let (mailbox, mail): (Mailbox, _) = mpsc::channel(64);
        let mut report = Report::new(&mailbox);
        let at = report.add(PreparingKind::Install, None, None, None);
        report.run(at).await;
        let progress = Progress::none();
        let work = progress.download("Downloading", async {
            for received in 1..=1_000 {
                progress.seen()(received, Some(1_000));
                tokio::time::sleep(Duration::from_millis(1)).await;
            }
            // Nothing moves for a long time: nothing is told.
            tokio::time::sleep(Duration::from_mins(1)).await;
            Ok::<(), String>(())
        });
        let ended = report.counted(at, &progress, Box::pin(work)).await;
        report.end(at, ended).await;
        drop(mailbox);
        let told = told(mail).await;
        let running = PreparingState::Running;
        assert_eq!(told.first(), Some(&(running, None, None)));
        assert_eq!(told.last(), Some(&(PreparingState::Done, None, None)));
        let bytes: Vec<u64> = told
            .iter()
            .filter_map(|(_, received, _)| *received)
            .collect();
        assert!((4..=6).contains(&bytes.len()), "in one second: {bytes:?}");
        assert!(bytes.is_sorted(), "{bytes:?}");
        assert_eq!(told[told.len() - 2], (running, Some(1_000), Some(1_000)));
    }

    #[tokio::test(start_paused = true)]
    async fn a_step_that_downloads_nothing_tells_no_bytes() {
        let (mailbox, mail): (Mailbox, _) = mpsc::channel(64);
        let mut report = Report::new(&mailbox);
        let at = report.add(PreparingKind::Adapter, None, None, None);
        report.run(at).await;
        let work = tokio::time::sleep(Duration::from_mins(1));
        report.counted(at, &Progress::none(), Box::pin(work)).await;
        drop(mailbox);
        assert_eq!(told(mail).await, [(PreparingState::Running, None, None)]);
    }
}
