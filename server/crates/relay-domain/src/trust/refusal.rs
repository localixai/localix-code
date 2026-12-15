//! Why an entry is not taken into an account's trust log. `NotNext` is the one a writer answers
//! by reading the log again and rebuilding its entry (409); every other reason is the entry's own
//! fault (400), and its label is what the relay answers.

/// Why an entry is refused.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum LogRefusal {
    /// Longer than 1 KiB.
    TooLong,
    /// Not the shape of an entry: the domain, a field cut short, a length past the end.
    Malformed,
    /// Bytes after the body or after the entry's last field.
    TrailingBytes,
    /// A kind the log does not know.
    UnknownKind,
    /// A name, platform or label that does not fit its rules.
    BadText,
    /// Another log's id.
    OtherLog,
    /// Its `seq` is not the next, or its `prev` is not the log's head.
    NotNext,
    /// The log holds its most entries already.
    Full,
    /// An empty log takes nothing but a genesis.
    NoGenesis,
    /// A genesis for a log that has one.
    GenesisExists,
    /// The signer is no key of the log that may sign this kind.
    UnknownSigner,
    /// The signature does not verify.
    BadSignature,
    /// A device's proof of its own key does not verify.
    BadPop,
    /// The id of the new device or key is a device or a key of the log already.
    IdTaken,
    /// An enrollment key that added a device already.
    KeyConsumed,
    /// No device (or open enrollment key) of the log by the named id.
    UnknownTarget,
    /// The last device of the log cannot be removed.
    LastDevice,
    /// The log holds its most devices.
    TooManyDevices,
    /// The log holds its most open enrollment keys.
    TooManyKeys,
}

impl LogRefusal {
    /// The reason as the relay answers it: `{"error":"<label>"}`.
    #[must_use]
    pub const fn label(self) -> &'static str {
        match self {
            Self::TooLong => "too_long",
            Self::Malformed => "malformed",
            Self::TrailingBytes => "trailing_bytes",
            Self::UnknownKind => "unknown_kind",
            Self::BadText => "bad_text",
            Self::OtherLog => "other_log",
            Self::NotNext => "not_next",
            Self::Full => "log_full",
            Self::NoGenesis => "no_genesis",
            Self::GenesisExists => "genesis_exists",
            Self::UnknownSigner => "unknown_signer",
            Self::BadSignature => "bad_signature",
            Self::BadPop => "bad_pop",
            Self::IdTaken => "id_taken",
            Self::KeyConsumed => "key_consumed",
            Self::UnknownTarget => "unknown_target",
            Self::LastDevice => "last_device",
            Self::TooManyDevices => "too_many_devices",
            Self::TooManyKeys => "too_many_keys",
        }
    }
}
