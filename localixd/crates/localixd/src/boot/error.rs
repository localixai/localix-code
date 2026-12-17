//! Why the daemon could not start ([`BootError`]), and what of it a log line may say: its kind
//! and cause, never a file's path, which names the person's home (S7).

use std::path::PathBuf;

/// Why the daemon could not start.
#[derive(Debug, thiserror::Error)]
pub enum BootError {
    /// Its folder could not be made private.
    #[error("{}: {source}", path.display())]
    Home {
        /// The folder.
        path: PathBuf,
        /// What the system said.
        #[source]
        source: std::io::Error,
    },
    /// A configuration file could not be read.
    #[error("{}: {source}", path.display())]
    Read {
        /// The file.
        path: PathBuf,
        /// What the system said.
        #[source]
        source: std::io::Error,
    },
    /// A configuration file says something the daemon does not take.
    #[error("{}: {source}", path.display())]
    Config {
        /// The file.
        path: PathBuf,
        /// What is wrong (boxed: it is large, and an error is passed up by value).
        #[source]
        source: Box<localixd_config::ConfigError>,
    },
    /// The harnesses' sources do not merge.
    #[error("harnesses: {0}")]
    Merge(#[from] localixd_config::MergeError),
    /// The store could not be opened.
    #[error("the store: {0}")]
    Store(#[from] localixd_store::Error),
}

impl BootError {
    /// Its kind and its cause, without the file's path: what a log line may hold (S7), as the
    /// path names the person's home.
    pub(crate) fn unpathed(&self) -> (&'static str, String) {
        match self {
            Self::Home { source, .. } => ("home", source.to_string()),
            Self::Read { source, .. } => ("read", source.to_string()),
            Self::Config { source, .. } => ("config", source.to_string()),
            Self::Merge(error) => ("harnesses", error.to_string()),
            Self::Store(error) => ("store", error.to_string()),
        }
    }
}
