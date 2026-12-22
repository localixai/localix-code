//! Why a call to a computer failed, and what that says of what was asked. The daemon says most of it in
//! words alone.

use localixd_contracts::ext::files::CHANGE_LATE;

/// A JSON-RPC error returned by `localixd serve` or a transport failure.
#[derive(Debug, Clone)]
pub struct RpcCallError {
    /// JSON-RPC error code when the daemon answered with an error object.
    pub code: Option<i64>,
    /// Human-readable error message.
    pub message: String,
    /// True when the underlying connection closed or broke (so the pool should evict it).
    pub disconnected: bool,
}

impl RpcCallError {
    /// Constructs a transport-disconnection error.
    #[must_use]
    pub fn disconnected(message: impl Into<String>) -> Self {
        Self {
            code: None,
            message: message.into(),
            disconnected: true,
        }
    }

    /// Whether the computer says that what was asked for is not there, a file being where its
    /// folder would be too. It says so in words alone.
    pub(crate) fn is_missing(&self) -> bool {
        let lower = self.message.to_ascii_lowercase();
        [
            "not found",
            "no such file",
            "no such folder",
            "not a folder",
        ]
        .iter()
        .any(|words| lower.contains(words))
    }

    /// Whether nobody knows if the change that was asked is done: the connection dropped first, or the
    /// computer gave up waiting for its own disk, which may do it yet. Of a read that failed so
    /// there is nothing to know.
    pub(crate) fn is_unsettled(&self) -> bool {
        self.disconnected
            || [
                "did not answer within",
                CHANGE_LATE,
                "stopped before it answered",
            ]
            .iter()
            .any(|words| self.message.contains(words))
    }

    /// Whether the computer says that something else than a file is there, in words alone too.
    pub(crate) fn is_no_file(&self) -> bool {
        self.message.contains("not a file")
    }

    /// Whether the computer says that the name something was to be given is taken, in words alone
    /// too.
    pub(crate) fn is_taken(&self) -> bool {
        self.message.contains("already there")
    }
}

/// A refusal in these words, over a connection that still stands.
impl From<String> for RpcCallError {
    fn from(message: String) -> Self {
        Self {
            code: None,
            message,
            disconnected: false,
        }
    }
}
