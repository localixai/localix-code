//! Speaking (`_ai.localix/voice/*`) carried out by `crate::voice`: each `Effect::Voice` handed on,
//! and what came of it a lane of its own into the shell, so a voice being heard never holds a
//! person's request up behind it, nor waits behind a harness's turn.

use localixd_core::{Input, VoiceCall, VoiceEvent, VoiceFound};
use tokio::sync::mpsc;
use tokio::task::JoinSet;

use crate::voice::Voice;

/// How many events wait for the core before what says them waits.
const LANE: usize = 256;

/// What the adapters carry speaking with: none before `serve` gives it, as for `acp --embedded`,
/// whose core is told there is nothing to speak with and asks nothing.
#[derive(Debug)]
pub(super) struct VoiceLink {
    voice: Option<Voice>,
    found: VoiceFound,
    post: mpsc::Sender<VoiceEvent>,
    events: mpsc::Receiver<VoiceEvent>,
}

impl VoiceLink {
    /// Nothing to speak with yet.
    pub(super) fn new() -> Self {
        let (post, events) = mpsc::channel(LANE);
        Self {
            voice: None,
            found: VoiceFound::default(),
            post,
            events,
        }
    }

    /// Speaks from now on with what `start` gives, told where to post its events.
    pub(super) fn serve(
        &mut self,
        start: impl FnOnce(mpsc::Sender<VoiceEvent>) -> (Voice, VoiceFound),
    ) {
        let (voice, found) = start(self.post.clone());
        (self.voice, self.found) = (Some(voice), found);
    }

    /// What there is to speak with, for the core.
    pub(super) fn found(&self) -> VoiceFound {
        self.found.clone()
    }

    pub(super) fn call(&mut self, tasks: &mut JoinSet<()>, call: VoiceCall) {
        if let Some(voice) = &mut self.voice {
            voice.call(tasks, call);
        }
    }

    /// The next event; pending while there is none. Safe to drop at any await.
    pub(super) async fn next(&mut self) -> Input {
        match self.events.recv().await {
            Some(event) => Input::Voice(event),
            // It holds a sender itself, so it never closes.
            None => std::future::pending().await,
        }
    }

    /// Once the shell has ended.
    pub(super) async fn close(&mut self) {
        if let Some(voice) = self.voice.take() {
            voice.close().await;
        }
    }
}
