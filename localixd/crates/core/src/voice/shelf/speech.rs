//! What the machine speaks with, on the shelf beside the packs: one item, brought and deleted whole.

use localixd_contracts::ext::speech::{VoiceModel, VoiceSpeech};
use localixd_contracts::ext::voice::LanguageCode;
use localixd_contracts::wire::Count;

use super::{At, Shelf};
use crate::io::{VoiceCall, VoiceItem, VoiceSpeechFound};

/// What the machine speaks with.
#[derive(Debug)]
pub(super) struct Speech {
    size: u64,
    pub(super) at: At,
    languages: Vec<LanguageCode>,
    model: Option<VoiceModel>,
}

impl Speech {
    pub(super) fn found(found: VoiceSpeechFound) -> Self {
        Self {
            size: found.size,
            at: At::found(found.here),
            languages: found.languages,
            model: found.model,
        }
    }
}

impl Shelf {
    /// Brings what the machine speaks with, or deletes it. A daemon built without speaking brings
    /// nothing: the state says so.
    pub(in crate::voice) fn speak(
        &mut self,
        on: bool,
        number: impl FnOnce() -> u32,
    ) -> Vec<VoiceCall> {
        let Some(speech) = &mut self.speech else {
            return Vec::new();
        };
        if on && speech.at.wanted() {
            return Vec::new();
        }
        if on {
            let job = number();
            speech.at = At::Coming {
                job,
                got: 0,
                size: speech.size,
            };
            let item = VoiceItem::Speech;
            return vec![VoiceCall::Bring { job, item }];
        }
        let was = std::mem::replace(&mut speech.at, At::Absent);
        (was != At::Absent)
            .then_some(VoiceCall::Drop(VoiceItem::Speech))
            .into_iter()
            .collect()
    }

    /// Whether a text can be said here.
    pub(in crate::voice) fn speaks(&self) -> bool {
        (self.speech.as_ref()).is_some_and(|speech| speech.at == At::Ready)
    }

    /// What the machine speaks with, as a client is told of it.
    pub(in crate::voice) fn speech(&self) -> Option<VoiceSpeech> {
        self.speech.as_ref().map(|speech| VoiceSpeech {
            size: Count::capped(speech.size),
            state: speech.at.told().into(),
            languages: speech.languages.clone(),
            model: speech.model.clone(),
        })
    }
}
