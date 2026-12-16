//! What a page may ask the relay for through the service (docs/SESSION.md, `POST /auth/ticket`
//! and `POST /auth/keep`): a ticket to connect to one machine, or to enroll; a device named by its
//! id, 32 lowercase hexadecimal characters.

use alloc::string::String;

/// A device's id: 32 lowercase hexadecimal characters.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DeviceId(String);

impl DeviceId {
    /// The id `raw`, when it is 32 lowercase hexadecimal characters.
    #[must_use]
    pub fn parse(raw: &str) -> Option<Self> {
        let hex = raw.len() == 32
            && raw
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
        hex.then(|| Self(String::from(raw)))
    }

    /// The id as text.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// What a ticket is for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Purpose {
    /// A stream to that machine.
    Connect(DeviceId),
    /// The page's own enrollment.
    Enroll,
}

#[cfg(test)]
#[path = "ticket_tests.rs"]
mod tests;
