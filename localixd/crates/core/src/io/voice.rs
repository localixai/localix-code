//! What speaking (`voice.rs`) asks of the shell, and what comes back: files brought and deleted by
//! the keeper of the daemon's `voice/` folder, and the port a voice is heard by
//! (`localixd_contracts::hearing`). A bring and a voice are numbered by the core, so a word about
//! one that was let go is known for what it is and passed by.

use std::collections::BTreeMap;

use localixd_contracts::ext::speech::VoiceModel;
use localixd_contracts::ext::voice::{LanguageCode, VoiceFault, VoiceLanguage, VoicePackId};
use localixd_contracts::hearing::{Order, Said};
use localixd_contracts::saying::{SayOrder, Spoke};

/// What the shell found of speaking on this machine at start.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct VoiceFound {
    /// The files every pack needs; none, this daemon was built without hearing.
    pub shared: Option<VoicePiece>,
    /// Every pack there is, in the list's order.
    pub packs: Vec<VoicePackFound>,
    /// The languages the person chose.
    pub languages: Vec<LanguageCode>,
    /// Whether this machine can record a voice itself.
    pub microphone: bool,
    /// What it speaks with; none, this daemon was built without speaking.
    pub speech: Option<VoiceSpeechFound>,
    /// What the packs are of.
    pub hears: Option<VoiceModel>,
}

/// What the machine speaks with, as the shell found it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VoiceSpeechFound {
    /// How many bytes it is to download, here or not.
    pub size: u64,
    /// Whether it is here.
    pub here: bool,
    /// The languages it speaks well.
    pub languages: Vec<LanguageCode>,
    /// What it is.
    pub model: Option<VoiceModel>,
}

/// Whether something is on this machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VoicePiece {
    /// Whole.
    Here,
    /// Not, or not all of it.
    Away {
        /// The bytes to download.
        size: u64,
    },
}

/// A pack of languages, as the shell found it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VoicePackFound {
    /// Its name.
    pub id: VoicePackId,
    /// Its languages.
    pub languages: Vec<VoiceLanguage>,
    /// Those it can be asked of whether who speaks has finished ([`Spoken::ends`](localixd_contracts::hearing::Spoken)).
    pub ends: BTreeMap<LanguageCode, u8>,
    /// How many bytes it is to download, here or not.
    pub size: u64,
    /// Whether it is here.
    pub here: bool,
}

/// What is brought as one.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum VoiceItem {
    /// The files every pack needs.
    Shared,
    /// A pack of languages.
    Pack(VoicePackId),
    /// What the machine speaks with.
    Speech,
}

/// What the core asks of the shell.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VoiceCall {
    /// Bring an item, in place of any bring of it before.
    Bring {
        /// The core's number for this bring.
        job: u32,
        /// What.
        item: VoiceItem,
    },
    /// Bring an item no further; a pack's file and what speaks are deleted.
    Drop(VoiceItem),
    /// Keep the languages the person chose.
    Keep(Vec<LanguageCode>),
    /// Ask it of what hears.
    Hear(Order),
    /// Ask it of what speaks.
    Say(SayOrder),
}

/// What the shell tells the core.
#[derive(Debug, Clone, PartialEq)]
pub enum VoiceEvent {
    /// Bytes of a bring came.
    Coming {
        /// Its number.
        job: u32,
        /// How many came.
        got: u64,
        /// How many there are.
        size: u64,
    },
    /// A bring is over: its item is here, whole.
    Brought {
        /// Its number.
        job: u32,
    },
    /// A bring is over, and nothing of it is here.
    NotBrought {
        /// Its number.
        job: u32,
        /// Why.
        why: VoiceFault,
    },
    /// What is here was not as it was installed: its item has to be brought again.
    Spoilt {
        /// What.
        item: VoiceItem,
        /// The bytes to download for it.
        size: u64,
    },
    /// Something was said of a voice.
    Said(Said),
    /// Something came of a text that is being said.
    Spoke(Spoke),
}
