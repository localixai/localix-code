//! The account's computers (docs/RELAY.md, "Computers"): how a machine admits its clients, what it
//! runs on, and the row the relay keeps per machine so a computer stays on its account's list
//! when its link ends. A row is written when a link opens and when it ends, events of the link's
//! own life; nothing sweeps the rows (LS-EVT-1). Past the account's most rows, the rows that have
//! been away longest give way to a new machine.

use crate::{DeviceId, Hello};
use alloc::string::String;
use alloc::vec::Vec;

/// How a machine admits its clients (docs/RELAY.md, "Admission by the account").
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
pub enum Admission {
    /// The account's trust log decides: every machine released before the word existed.
    #[default]
    Log,
    /// Every client whose token is of the machine's own account is let in.
    Account,
}

impl Admission {
    /// The word on the wire, when it is one of the two.
    #[must_use]
    pub fn parse(word: &str) -> Option<Self> {
        match word {
            "log" => Some(Self::Log),
            "account" => Some(Self::Account),
            _ => None,
        }
    }

    /// The word on the wire and in the store.
    #[must_use]
    pub const fn label(self) -> &'static str {
        match self {
            Self::Log => "log",
            Self::Account => "account",
        }
    }

    /// Whether the account's trust log decides who reaches the machine, so a removal from the
    /// log ends its sockets.
    #[must_use]
    pub const fn heeds_log(self) -> bool {
        match self {
            Self::Log => true,
            Self::Account => false,
        }
    }
}

/// The relay's word to a machine on a stream's client (docs/RELAY.md, "Streams"): a machine that
/// named an admission hears whether the client is a member of its account or a guest; one that
/// named none hears nothing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ClientWord {
    /// The machine named no admission: nothing is said.
    Unsaid,
    /// A client admitted by a token or a page's ticket of the machine's account.
    Member,
    /// A guest, at `/v1/pair` or `/v1/reach`.
    Guest,
}

/// What a machine runs on: a word the list shows an icon and a hint by.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Platform {
    /// macOS.
    Macos,
    /// Linux.
    Linux,
    /// Windows.
    Windows,
    /// Android.
    Android,
}

impl Platform {
    /// The word on the wire, when it is one of the four.
    #[must_use]
    pub fn parse(word: &str) -> Option<Self> {
        match word {
            "macos" => Some(Self::Macos),
            "linux" => Some(Self::Linux),
            "windows" => Some(Self::Windows),
            "android" => Some(Self::Android),
            _ => None,
        }
    }

    /// The word on the wire and in the store.
    #[must_use]
    pub const fn label(self) -> &'static str {
        match self {
            Self::Macos => "macos",
            Self::Linux => "linux",
            Self::Windows => "windows",
            Self::Android => "android",
        }
    }
}

/// One machine of an account as the relay keeps it, whether or not its link is held.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Computer {
    /// Its device id.
    pub device: DeviceId,
    /// The name its person gave it.
    pub name: String,
    /// Its hostname.
    pub hostname: String,
    /// The version of localixd it last ran.
    pub version: String,
    /// What it runs on, when it said.
    pub platform: Option<Platform>,
    /// How it admits its clients.
    pub admission: Admission,
    /// Whether its remote access is on, as it last said.
    pub remote: bool,
    /// The last moment its link was held, in Unix seconds.
    pub seen: u64,
    /// The grant (`gid`) of the token its link opened with: how a bearer with no proof is known
    /// as this machine (`PUT /v1/machines/self`).
    pub grant: Option<String>,
}

impl Computer {
    /// The row a link of `device` that said `hello` makes at `now`, under `grant`: remote access
    /// on, seen now.
    #[must_use]
    pub fn linked(device: DeviceId, hello: &Hello, grant: Option<String>, now: u64) -> Self {
        Self {
            device,
            name: String::from(hello.name()),
            hostname: String::from(hello.hostname()),
            version: String::from(hello.version()),
            platform: hello.platform(),
            admission: hello.admission(),
            remote: true,
            seen: now,
            grant,
        }
    }
}

/// The rows of `rows` that give way to `newcomer`, oldest `seen` first, so that at most `most`
/// rows are kept with it; a row whose machine holds its link (`held`) never does. A machine
/// already listed takes no one's place.
#[must_use]
pub fn gives_way(
    rows: &[Computer],
    newcomer: &DeviceId,
    held: &[DeviceId],
    most: usize,
) -> Vec<DeviceId> {
    if rows.iter().any(|r| r.device == *newcomer) {
        return Vec::new();
    }
    let over = (rows.len() + 1).saturating_sub(most);
    let mut away: Vec<&Computer> = rows.iter().filter(|r| !held.contains(&r.device)).collect();
    away.sort_by_key(|r| r.seen);
    away.into_iter()
        .take(over)
        .map(|r| r.device.clone())
        .collect()
}

#[cfg(test)]
#[path = "computer_tests.rs"]
mod tests;
