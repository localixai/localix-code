//! Android only: the daemon this phone will run for itself. Not built yet; this is the seam the
//! next step fills, so the page and the rest of the shell do not change when it comes.
//!
//! Today the person installs Termux, a Linux system in it (proot-distro, Ubuntu), node, their
//! agents and localixd, makes a device token and starts `localixd serve` with a loopback port;
//! the page connects to that port. The next step does all of it inside the app:
//!
//! 1. [`LocalDaemon::prepare`] unpacks an Ubuntu root file system into the app's private storage
//!    and runs it under proot, with no root access to the phone.
//! 2. [`LocalDaemon::install`] puts node, the agents the person chose and localixd into it.
//! 3. [`LocalDaemon::token`] makes this app's device and its token (`localixd devices add`), kept
//!    in the app's storage and handed to the page, which then needs no setup screen.
//! 4. [`LocalDaemon::serve`] starts `localixd serve` on a loopback port that allows the page's
//!    origin, inside a foreground service (a Kotlin plugin of this app), so Android does not stop
//!    the daemon while a turn runs with the screen off.
//!
//! The page will call these through Tauri commands; each step is idempotent, so a second launch
//! resumes where the first stopped.

use std::fmt;

/// Why a step of the phone's own daemon could not be taken.
#[derive(Debug)]
pub enum DaemonError {
    /// The step is not built yet.
    NotYet,
    /// The Linux system, a tool or the daemon failed, with what it said.
    Failed(String),
}

impl fmt::Display for DaemonError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotYet => f.write_str("the phone's own localixd is not built yet"),
            Self::Failed(said) => write!(f, "the phone's own localixd failed: {said}"),
        }
    }
}

impl std::error::Error for DaemonError {}

/// Where a running daemon listens and the token that names this app's device to it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Served {
    /// The loopback port of `[listen] tcp`.
    pub port: u16,
    /// A device token of `localixd devices add <name> --token`.
    pub token: String,
}

/// The steps that bring up a daemon on this phone, in order; each may be taken again safely.
pub trait LocalDaemon {
    /// Unpacks the Linux system into the app's storage, once.
    fn prepare(&mut self) -> Result<(), DaemonError>;
    /// Installs node, the chosen agents and localixd into it, or brings them up to date.
    fn install(&mut self) -> Result<(), DaemonError>;
    /// Makes this app's device and returns its token; the same device on a second call.
    fn token(&mut self, device: &str) -> Result<String, DaemonError>;
    /// Starts `localixd serve` in the foreground service, or finds the one running.
    fn serve(&mut self) -> Result<Served, DaemonError>;
}

/// The daemon as it is today: the person runs it, so every step says it is not built yet.
#[derive(Debug, Default)]
pub struct NotYet;

impl LocalDaemon for NotYet {
    fn prepare(&mut self) -> Result<(), DaemonError> {
        Err(DaemonError::NotYet)
    }

    fn install(&mut self) -> Result<(), DaemonError> {
        Err(DaemonError::NotYet)
    }

    fn token(&mut self, _device: &str) -> Result<String, DaemonError> {
        Err(DaemonError::NotYet)
    }

    fn serve(&mut self) -> Result<Served, DaemonError> {
        Err(DaemonError::NotYet)
    }
}
