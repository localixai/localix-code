//! Speaking to a client in place of typing (`_ai.localix/voice/*`): the packs of languages a person
//! may bring to this machine, the languages they speak, and a voice heard word by word. The words
//! are found on the machine by the daemon itself (`crate::hearing`), so no sound leaves it. A voice belongs to the connection that began it and ends with it; its words and its
//! sound are told to that connection alone and are never kept or logged (S7).
//!
//! What a client receives is open where a newer daemon may add a value, as every shape of ours.

use serde::{Deserialize, Deserializer, Serialize};

use crate::ext::speech::{VoiceModel, VoiceSpeech};
use crate::ids::VoiceId;
use crate::wire::base64::{decode, encode};
use crate::wire::{
    Count, Meta, Open, OpenKind, Share, Tagged, Variant, chars_within, nullable, present, some_of,
    text,
};

/// The most of a voice's sound one message brings, decoded: a second of it.
pub const VOICE_SOUND_BYTES: usize = 32 * 1024;
/// The characters those bytes are at most, as base64 writes them.
const SOUND_CHARS: usize = VOICE_SOUND_BYTES.div_ceil(3) * 4;
/// How many samples a second of a voice's sound has: mono, 16 bits each, the low byte first.
pub const VOICE_SAMPLES_A_SECOND: u64 = 16_000;
/// The longest a voice may be: ten minutes.
pub const VOICE_MOST_MS: u64 = 10 * 60 * 1000;
/// The most phrases a voice is given to expect.
pub const VOICE_PHRASES: usize = 64;
/// The most languages one call names.
const LANGUAGES: usize = 64;

/// Two or three lowercase letters.
fn code(text: &str) -> Option<&str> {
    let lower = text.bytes().all(|byte| byte.is_ascii_lowercase());
    (lower && (2..=3).contains(&text.len())).then_some(text)
}

text!(
    /// A language's code (ISO 639): `en`, `yue`.
    LanguageCode,
    "a language's code",
    code
);

text!(
    /// A pack of languages: its languages' codes joined by dashes (`en-ru-uk`), which is also the
    /// name of its file, so nothing that could be a path is one.
    VoicePackId,
    "a pack of languages",
    |text| (text.len() <= 64 && text.split('-').all(|part| code(part).is_some())).then_some(text)
);

text!(
    /// Words likely to be said in a voice: a project's name, a person's.
    VoicePhrase,
    "a phrase (1 to 64 characters)",
    |text| chars_within(text, 1, 64).then_some(text)
);

/// Why a part of speaking is not here, or a voice could not go on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum VoiceFault {
    /// The network, or what it was asked of, did not answer: to try again.
    Offline,
    /// What came is not what was asked for: its digest differs.
    Damaged,
    /// The disk has no room for it.
    Space,
    /// There is none for this kind of machine.
    Unsupported,
    /// Anything else: it could not be written, say.
    Broken,
}

impl Variant for VoiceFault {}

/// Why a voice ended by itself: a [`VoiceFault`], or what only a voice meets.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum VoiceEnd {
    /// As [`VoiceFault::Offline`].
    Offline,
    /// As [`VoiceFault::Damaged`].
    Damaged,
    /// As [`VoiceFault::Space`].
    Space,
    /// As [`VoiceFault::Unsupported`].
    Unsupported,
    /// It could not be heard further.
    Broken,
    /// Nothing was said.
    Silent,
    /// The system does not let the microphone be used.
    MicrophoneRefused,
    /// The machine has no microphone, or it went away.
    NoMicrophone,
    /// It went past ten minutes.
    TooLong,
}

impl Variant for VoiceEnd {}

/// Where a pack of languages, or the files every pack needs, stand on this machine.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "at", rename_all = "kebab-case")]
pub enum VoiceStand {
    /// It is not here.
    Absent,
    /// It is on its way.
    Coming {
        /// The bytes that came.
        got: Count,
        /// The bytes there are.
        size: Count,
    },
    /// It is here, whole.
    Ready,
    /// It could not be brought, or cannot be used; adding a pack tries again.
    Failed {
        /// Why.
        why: Open<VoiceFault>,
    },
}

impl Tagged for VoiceStand {
    const TAG: &'static str = "at";
    const KINDS: &'static [&'static str] = &["absent", "coming", "ready", "failed"];
}

/// A language of a pack.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceLanguage {
    /// Its code.
    pub code: LanguageCode,
    /// Its name in English.
    pub name: String,
}

/// A pack of languages: one file, brought and removed whole.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoicePack {
    /// Its name, which a client asks for it by.
    pub id: VoicePackId,
    /// What may be spoken with it.
    pub languages: Vec<VoiceLanguage>,
    /// How many bytes it is to download.
    pub size: Count,
    /// Where it stands.
    pub state: OpenKind<VoiceStand>,
}

/// Speaking on this machine, whole: what `voice/read` answers and `voice/changed` tells.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceState {
    /// The files every pack needs, brought with the first; failed and `unsupported` where this
    /// daemon was built without hearing.
    pub engine: OpenKind<VoiceStand>,
    /// Every pack there is, in the list's own order.
    pub packs: Vec<VoicePack>,
    /// The languages the person speaks: of packs that are here alone.
    pub languages: Vec<LanguageCode>,
    /// Whether this machine can record the voice itself (`machine`).
    pub microphone: bool,
    /// What it speaks with, where it can speak: absent from a daemon that cannot.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub speech: Option<VoiceSpeech>,
    /// What the packs are of.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hears: Option<VoiceModel>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// 1 to [`LANGUAGES`] codes.
fn codes<'de, D: Deserializer<'de>>(from: D) -> Result<Vec<LanguageCode>, D::Error> {
    some_of(from, LANGUAGES, "languages").map(Option::unwrap_or_default)
}

/// `_ai.localix/voice/add`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceAddParams {
    /// The pack to bring.
    pub pack: VoicePackId,
    /// Which of its languages the person speaks: on once it is here.
    #[serde(deserialize_with = "codes")]
    pub languages: Vec<LanguageCode>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/voice/remove`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceRemoveParams {
    /// The pack to delete, or to bring no further.
    pub pack: VoicePackId,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/voice/languages`' params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceLanguagesParams {
    /// Every language the person speaks from now on, each of a pack that is here.
    #[serde(deserialize_with = "codes")]
    pub languages: Vec<LanguageCode>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// Who records a voice.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VoiceSource {
    /// The client, which sends its sound (`voice/audio`).
    Client,
    /// This machine's own microphone.
    Machine,
}

/// At most [`VOICE_PHRASES`] phrases.
fn phrases<'de, D: Deserializer<'de>>(from: D) -> Result<Option<Vec<VoicePhrase>>, D::Error> {
    let given = Vec::<VoicePhrase>::deserialize(from)?;
    if given.len() > VOICE_PHRASES {
        let most = format_args!("at most {VOICE_PHRASES} phrases");
        return Err(serde::de::Error::custom(most));
    }
    Ok(Some(given))
}

/// `_ai.localix/voice/start`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceStartParams {
    /// Who records it.
    pub source: VoiceSource,
    /// Names likely to be said, so they are heard as they are written.
    #[serde(default, deserialize_with = "phrases")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phrases: Option<Vec<VoicePhrase>>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/voice/start`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceStartResult {
    /// The voice, this connection's alone.
    pub voice: VoiceId,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// The voice `_ai.localix/voice/finish` or `cancel` is about.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceParams {
    /// The voice.
    pub voice: VoiceId,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/voice/finish`'s result: the voice's final words.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceFinishResult {
    /// All of them; empty when nothing was said.
    pub text: String,
    /// The language they were heard in; none where none was.
    #[serde(deserialize_with = "nullable")]
    pub language: Option<LanguageCode>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// Sound as the wire carries it: base64 of at most [`VOICE_SOUND_BYTES`]. Its `Debug` says only
/// how many bytes, so what a person said never reaches a log (S7).
#[derive(Clone, PartialEq, Eq)]
pub struct VoiceSound(Vec<u8>);

impl From<Vec<u8>> for VoiceSound {
    fn from(samples: Vec<u8>) -> Self {
        Self(samples)
    }
}

impl VoiceSound {
    /// The samples.
    #[must_use]
    pub fn as_bytes(&self) -> &[u8] {
        &self.0
    }

    /// The samples, taken.
    #[must_use]
    pub fn into_bytes(self) -> Vec<u8> {
        self.0
    }
}

impl std::fmt::Debug for VoiceSound {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "VoiceSound({} bytes)", self.0.len())
    }
}

impl Serialize for VoiceSound {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&encode(&self.0))
    }
}

impl<'de> Deserialize<'de> for VoiceSound {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let text = String::deserialize(deserializer)?;
        if text.len() > SOUND_CHARS {
            let most = format_args!("at most {VOICE_SOUND_BYTES} bytes of sound");
            return Err(serde::de::Error::custom(most));
        }
        decode(&text).map(Self).map_err(serde::de::Error::custom)
    }
}

/// `_ai.localix/voice/audio`: the next of a voice's sound, from the client that records it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceAudio {
    /// The voice.
    pub voice: VoiceId,
    /// Its samples, whole ones: mono, 16 bits, 16 kHz, the low byte first.
    pub data: VoiceSound,
}

/// `_ai.localix/voice/heard`: the words of a voice so far.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceHeard {
    /// The voice.
    pub voice: VoiceId,
    /// Words that stay as they are: said again only with more after them.
    pub settled: String,
    /// Words after them that may still change: in place of the last.
    pub open: String,
    /// How loud it is now, for a voice this machine records.
    pub level: Share,
    /// The language it is heard in, once it is known.
    #[serde(deserialize_with = "nullable")]
    pub language: Option<LanguageCode>,
    /// How likely who speaks has finished what they say, told in the silence after it: from a half on it
    /// is likelier than not, in every language. Left out while they speak, and for a language it was not
    /// measured in.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub done: Option<Share>,
}

/// `_ai.localix/voice/ended`: a voice ended before the client finished or cancelled it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct VoiceEnded {
    /// The voice.
    pub voice: VoiceId,
    /// Why.
    pub why: Open<VoiceEnd>,
}

crate::wire::objects!(
    VoiceLanguage,
    VoicePack,
    VoiceState,
    VoiceAddParams,
    VoiceRemoveParams,
    VoiceLanguagesParams,
    VoiceStartParams,
    VoiceStartResult,
    VoiceParams,
    VoiceFinishResult,
    VoiceAudio,
    VoiceHeard,
    VoiceEnded,
);

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{VoiceAudio, VoicePackId};
    use crate::wire::base64::encode;

    /// A pack's name becomes a file's: nothing that reads as a path or an option is one.
    #[test]
    fn a_pack_is_named_by_its_languages_codes_alone() {
        for bad in [
            "", "-en", "en-", "en--ru", "../en", "en/ru", "EN", "e", "engl", "en.tzf",
        ] {
            assert!(VoicePackId::try_from(bad.to_owned()).is_err(), "{bad}");
        }
        for good in ["am", "yue", "en-ru-uk", "bg-sr-hr-bs-sl-mk"] {
            assert!(VoicePackId::try_from(good.to_owned()).is_ok(), "{good}");
        }
    }

    #[test]
    fn a_message_brings_at_most_a_second_of_sound_and_never_shows_it() {
        let sound = |bytes: usize| json!({ "voice": "v", "data": encode(&vec![7_u8; bytes]) });
        let whole: VoiceAudio = serde_json::from_value(sound(super::VOICE_SOUND_BYTES)).unwrap();
        assert!(format!("{whole:?}").contains("VoiceSound(32768 bytes)"));
        assert!(serde_json::from_value::<VoiceAudio>(sound(super::VOICE_SOUND_BYTES + 3)).is_err());
    }
}
