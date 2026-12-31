//! A text spoken by this machine to a client (`_ai.localix/voice/say`): who speaks it, and its sound
//! as it is worked out. The files are one download, brought and removed at a client's word
//! (`_ai.localix/voice/speech`), and no text leaves the machine for it. What is said belongs to the
//! connection that asked, ends with it, and is never kept or logged (S7).

use serde::{Deserialize, Serialize};

use crate::ext::voice::{LanguageCode, VoiceEnd, VoiceSound, VoiceStand};
use crate::ids::VoiceId;
use crate::wire::{Count, Meta, Open, OpenKind, chars_within, nullable, present, text};

/// How many samples a second of what is spoken has: mono, 16 bits each, the low byte first.
pub const SPEECH_SAMPLES_A_SECOND: u32 = 44_100;
/// The most characters said at once: some two minutes of them.
pub const SPEECH_CHARS: usize = 2000;

text!(
    /// What is to be said.
    VoiceText,
    "a text to say (1 to 2000 characters)",
    |text| chars_within(text, 1, SPEECH_CHARS).then_some(text)
);

/// Who speaks.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VoiceSpeaker {
    /// A woman.
    Female,
    /// A man.
    Male,
}

/// A model this machine works with, as its makers say of it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceModel {
    /// What it is called.
    pub name: String,
    /// Who made it.
    pub maker: String,
    /// The licence it is given out under.
    pub license: String,
    /// Where it is given out, and downloaded from.
    pub page: String,
}

/// What this machine speaks with, whole.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceSpeech {
    /// How many bytes it is to download.
    pub size: Count,
    /// Where it stands.
    pub state: OpenKind<VoiceStand>,
    /// The languages it speaks well.
    pub languages: Vec<LanguageCode>,
    /// What it is.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<VoiceModel>,
}

/// `_ai.localix/voice/speech`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceSpeechParams {
    /// Whether what the machine speaks with is to be here: brought, or deleted.
    pub on: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/voice/say`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceSayParams {
    /// What to say, in plain words.
    pub text: VoiceText,
    /// Who says it.
    pub speaker: VoiceSpeaker,
    /// The language it is in.
    pub language: LanguageCode,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/voice/spoke`: the next sound of what this connection asked to be said.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceSpoke {
    /// What it is of, as `voice/say` answered.
    pub voice: VoiceId,
    /// Its samples, whole ones: mono, 16 bits, 44.1 kHz, the low byte first.
    pub data: VoiceSound,
}

/// `_ai.localix/voice/spoken`: all of it was sent, or it ended before.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceSpoken {
    /// What is over.
    pub voice: VoiceId,
    /// Why it ended before its last word; null, it was all said.
    #[serde(deserialize_with = "nullable")]
    pub why: Option<Open<VoiceEnd>>,
}

crate::wire::objects!(
    VoiceModel,
    VoiceSpeech,
    VoiceSpeechParams,
    VoiceSayParams,
    VoiceSpoke,
    VoiceSpoken,
);
