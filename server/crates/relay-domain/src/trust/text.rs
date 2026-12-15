//! The text fields of the trust log (`localix-trust/1`): a device's name and platform and an
//! enrollment key's label. A field is UTF-8 already trimmed, with no control character, within its
//! bounds in bytes; a platform is one of the six the log knows. The bytes are signed, so a field is
//! taken exactly as written or refused, never trimmed or cut to fit.

use alloc::string::String;

/// The platforms a device may name.
pub const PLATFORMS: [&str; 6] = ["macos", "linux", "windows", "ios", "android", "browser"];

/// Which text field of the log.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LogField {
    /// A device's name: 1 to 64 bytes.
    Name,
    /// A device's platform: one of `PLATFORMS`.
    Platform,
    /// An enrollment key's label: 1 to 64 bytes.
    Label,
}

impl LogField {
    /// The most bytes the field holds.
    const fn most(self) -> usize {
        match self {
            Self::Name | Self::Label => 64,
            Self::Platform => 16,
        }
    }
}

/// A text field that fits its rules; nothing else can be one.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct LogText(String);

impl LogText {
    /// `text` as `field`, when it fits: 1 to the field's most bytes, trimmed, no control
    /// character, and for a platform one of `PLATFORMS`.
    #[must_use]
    pub fn new(field: LogField, text: &str) -> Option<Self> {
        let sized = (1..=field.most()).contains(&text.len());
        let clean = text.trim() == text && !text.chars().any(char::is_control);
        let known = field != LogField::Platform || PLATFORMS.contains(&text);
        (sized && clean && known).then(|| Self(String::from(text)))
    }

    /// The text.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

#[cfg(test)]
#[path = "text_tests.rs"]
mod tests;
