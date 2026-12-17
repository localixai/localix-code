//! A machine's `hello` (docs/RELAY.md, "The link"): what it says of itself once its link is
//! admitted, and what `GET /v1/machines` shows its account's other devices. Each text is trimmed
//! and bounded, and holds no control character, so a name never breaks a list or a log line; the
//! Noise key is the X25519 public key a client pins (32 bytes). It also says how the machine
//! admits its clients (absent: by the account's log) and what it runs on, when it says.

use crate::{Admission, Platform};
use alloc::string::String;

/// The longest name or hostname, in characters.
const LONG_NAME: usize = 255;
/// The longest version, in characters.
const LONG_VERSION: usize = 64;

/// A machine's account of itself.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Hello {
    name: String,
    hostname: String,
    version: String,
    noise: [u8; 32],
    /// How it admits, when it named it: a machine that names any reads the relay's word on each
    /// stream's client (docs/RELAY.md, "Streams").
    admission: Option<Admission>,
    platform: Option<Platform>,
}

/// The field of a `hello` that cannot be taken.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BadHello {
    /// The name is empty, too long or holds a control character.
    Name,
    /// The hostname is.
    Hostname,
    /// The version is.
    Version,
}

impl Hello {
    /// The hello of these fields, each trimmed.
    ///
    /// # Errors
    /// The first field that is empty, longer than its bound or holds a control character.
    pub fn new(
        name: &str,
        hostname: &str,
        version: &str,
        noise: [u8; 32],
    ) -> Result<Self, BadHello> {
        Ok(Self {
            name: text(name, LONG_NAME).ok_or(BadHello::Name)?,
            hostname: text(hostname, LONG_NAME).ok_or(BadHello::Hostname)?,
            version: text(version, LONG_VERSION).ok_or(BadHello::Version)?,
            noise,
            admission: None,
            platform: None,
        })
    }

    /// The same hello, saying it admits its clients by `admission` and runs on `platform`.
    #[must_use]
    pub const fn admitting(mut self, admission: Admission, platform: Option<Platform>) -> Self {
        self.admission = Some(admission);
        self.platform = platform;
        self
    }

    /// The same hello, naming no admission (so the log's) and running on `platform`.
    #[must_use]
    pub const fn running(mut self, platform: Option<Platform>) -> Self {
        self.platform = platform;
        self
    }

    /// How the machine admits its clients; the log's when it named none.
    #[must_use]
    pub fn admission(&self) -> Admission {
        self.admission.unwrap_or_default()
    }

    /// Whether the hello named an admission: such a machine is told whether each stream's client
    /// is a member of its account or a guest.
    #[must_use]
    pub const fn says_admission(&self) -> bool {
        self.admission.is_some()
    }

    /// What the machine runs on, when it said.
    #[must_use]
    pub const fn platform(&self) -> Option<Platform> {
        self.platform
    }

    /// The name the person gave the machine.
    #[must_use]
    pub fn name(&self) -> &str {
        &self.name
    }

    /// The machine's hostname.
    #[must_use]
    pub fn hostname(&self) -> &str {
        &self.hostname
    }

    /// The version of localixd it runs.
    #[must_use]
    pub fn version(&self) -> &str {
        &self.version
    }

    /// Its Noise (X25519) public key.
    #[must_use]
    pub const fn noise(&self) -> &[u8; 32] {
        &self.noise
    }
}

/// `raw` trimmed, when it is 1 to `longest` characters with no control character.
fn text(raw: &str, longest: usize) -> Option<String> {
    let trimmed = raw.trim();
    let count = trimmed.chars().count();
    let fits = (1..=longest).contains(&count) && !trimmed.chars().any(char::is_control);
    fits.then(|| String::from(trimmed))
}

#[cfg(test)]
#[path = "hello_tests.rs"]
mod tests;
