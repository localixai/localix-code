//! Patches under way. One that has begun to change files goes to its end, or puts back what it can,
//! whatever becomes of its caller: a cancelled call, a client that hung up and a request dropped
//! half way would each leave it cut between two steps, with nobody told. A provider of computers
//! keeps one [`Patches`]; a process about to end waits for them ([`Patches::ended`]).

use std::sync::Arc;
use std::time::Duration;

use tokio::sync::{Semaphore, watch};

/// How many patches of one provider change files at once (S6); the next one waits.
const AT_ONCE: usize = 16;

/// How long the end of a process waits for them: as long as `localixd serve` gives one change of a
/// file.
const ENDED_WITHIN: Duration = Duration::from_secs(60);

/// The patches of one provider of computers that are changing files.
#[derive(Clone, Debug)]
pub struct Patches {
    places: Arc<Semaphore>,
    /// How many run now, those of every provider made [`beside`](Self::beside) this one too.
    running: watch::Sender<usize>,
}

impl Default for Patches {
    fn default() -> Self {
        Self::counted_in(watch::Sender::new(0))
    }
}

/// One patch that runs, counted until this is dropped.
struct Running(watch::Sender<usize>);

impl Drop for Running {
    fn drop(&mut self) {
        self.0
            .send_modify(|running| *running = running.saturating_sub(1));
    }
}

impl Patches {
    fn counted_in(running: watch::Sender<usize>) -> Self {
        Self {
            places: Arc::new(Semaphore::new(AT_ONCE)),
            running,
        }
    }

    /// The patches of another provider in the same process, with places of its own: either's
    /// [`ended`](Self::ended) waits for both.
    #[must_use]
    pub fn beside(&self) -> Self {
        Self::counted_in(self.running.clone())
    }

    /// Runs `work` to its end in a task of its own, once there is a place for it: dropping this
    /// call then no longer stops it. None when `work` did not end by itself.
    pub(crate) async fn finish<T: Send + 'static>(
        &self,
        work: impl Future<Output = T> + Send + 'static,
    ) -> Option<T> {
        let place = Arc::clone(&self.places).acquire_owned().await.ok()?;
        self.running
            .send_modify(|running| *running = running.saturating_add(1));
        let running = Running(self.running.clone());
        let task = tokio::spawn(async move {
            let done = work.await;
            drop((place, running));
            done
        });
        task.await.ok()
    }

    /// Waits until none is changing files, for a minute at most.
    pub async fn ended(&self) {
        let mut running = self.running.subscribe();
        let none = running.wait_for(|running| *running == 0);
        drop(tokio::time::timeout(ENDED_WITHIN, none).await);
    }
}
