//! A file of this machine as a device reads it on the go (`docs/channels.md`, "Files"): what the
//! device asks and what finding the file comes to. The link's streams carry the bytes and know no
//! folder ([`crate::link`]); the files know the folders and no stream ([`crate::files`]); `serve`
//! hands the one's [`Finder`] to the other.

use std::sync::Arc;

use localixd_channels::INITIAL_WINDOW;
use localixd_contracts::access::{Capability, DeviceGrant};
use localixd_contracts::ext::files::{EntryPath, Root};
use localixd_contracts::wire::{Count, NonNegative, Whole};
use localixd_core::access::allows;
use localixd_fs::tree::OpenFile;
use serde::{Deserialize, Serialize};

/// What a device asks: the bytes of `path` in `root` from `offset`, `length` of them at most.
#[derive(Debug, Deserialize)]
pub struct Asked {
    /// The folder.
    pub root: Root,
    /// The file in it.
    pub path: EntryPath,
    /// The first byte; the file's first when not said.
    #[serde(default)]
    pub offset: Option<Count>,
    /// How many bytes at most; to the file's end when not said.
    #[serde(default)]
    pub length: Option<Count>,
    /// How many bytes may come before the device's first credit; every channel's first window when
    /// not said.
    #[serde(default)]
    pub window: Option<Whole<1, { INITIAL_WINDOW as u64 }>>,
}

impl Asked {
    /// The first byte asked for.
    #[must_use]
    pub fn first(&self) -> u64 {
        self.offset.map_or(0, Whole::get)
    }

    /// How many bytes a file of `size` gives: none past its end.
    #[must_use]
    pub fn bytes_of(&self, size: u64) -> u64 {
        let after = size.saturating_sub(self.first());
        self.length.map_or(after, |length| length.get().min(after))
    }

    /// How many bytes may come before the device's first credit.
    #[must_use]
    pub fn first_window(&self) -> u32 {
        (self.window)
            .and_then(|bytes| u32::try_from(bytes.get()).ok())
            .unwrap_or(INITIAL_WINDOW)
    }
}

/// The file as it was opened, in the very numbers `files/read` gives.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Stamp {
    /// Its size.
    pub size: Count,
    /// Last modified, in milliseconds since the epoch.
    pub modified: NonNegative,
}

/// A file found, open at the first byte asked for.
#[derive(Debug)]
pub struct Found {
    /// The file.
    pub file: OpenFile,
    /// How many of its bytes are asked for.
    pub bytes: u64,
    /// The folder's real path, which each change of the device's grant is held to.
    pub root: String,
    /// What the device is told of it.
    pub stamp: Stamp,
}

/// Why a file is not read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotFound {
    /// The folder is not named by an absolute path.
    Unnamed,
    /// The device may not read there.
    Denied,
    /// No such file.
    Missing,
    /// The disk did not give it.
    Unread,
}

/// Finds what a device of a grant asks for, as every files call finds a file; none is let in to
/// nothing. A blocking call.
pub type Finder =
    Arc<dyn Fn(&Asked, Option<&DeviceGrant>) -> Result<Found, NotFound> + Send + Sync>;

/// Whether `grant` lets its device read the files of `root`, a real path, unasked; none lets
/// nothing.
#[must_use]
pub fn may_read(grant: Option<&DeviceGrant>, root: &str) -> bool {
    grant.is_some_and(|grant| allows(grant, Capability::FilesRead, Some(root), None))
}
