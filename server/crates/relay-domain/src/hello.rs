//! A machine's `hello` (docs/RELAY.md, "The link"): what it says of itself once its link is
//! admitted, and what `GET /v1/machines` shows its account's other devices. Each text is trimmed
//! and bounded, and holds no control character, so a name never breaks a list or a log line; the
//! Noise key is the X25519 public key a client pins (32 bytes).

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
        })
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
