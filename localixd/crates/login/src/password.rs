//! A password as the daemon takes it: parsed once at the edge (api-parse-dont-validate), wiped on
//! drop, never printed by `Debug` (S7). It is the bytes of its UTF-8 text exactly, as a browser's
//! `TextEncoder` gives them: no trimming or normalising here, so what a person typed is what both
//! ends stretch.

use opaque_ke::rand::RngCore;
use zeroize::Zeroizing;

use crate::error::LoginError;
use crate::random::Random;

/// The letters a made password is drawn from: Crockford's base 32 in lower case (no i, l, o, u),
/// 32 of them, so each byte's low five bits pick one without bias.
const ALPHABET: &[u8; 32] = b"0123456789abcdefghjkmnpqrstvwxyz";
/// A made password's groups and their letters: 20 letters, 100 bits.
const GROUPS: usize = 4;
const GROUP_LETTERS: usize = 5;

/// The daemon's password.
pub struct Password(Zeroizing<String>);

impl Password {
    /// The fewest characters a password has: the network login is guessed online only, one try
    /// a round trip, but a short password still falls to a patient guesser.
    pub const MIN_CHARS: usize = 8;
    /// The most bytes a password has.
    pub const MAX_BYTES: usize = 1024;

    /// A password from what a person gave, taken over and wiped with it.
    ///
    /// # Errors
    /// [`LoginError::TooShort`], [`LoginError::TooLong`] or [`LoginError::Control`] by the rules
    /// above.
    pub fn new(text: String) -> Result<Self, LoginError> {
        let text = Zeroizing::new(text);
        if text.len() > Self::MAX_BYTES {
            return Err(LoginError::TooLong);
        }
        if text.chars().count() < Self::MIN_CHARS {
            return Err(LoginError::TooShort);
        }
        if text.chars().any(char::is_control) {
            return Err(LoginError::Control);
        }
        Ok(Self(text))
    }

    /// A new password, `xxxxx-xxxxx-xxxxx-xxxxx` of 100 random bits, for `--generate`.
    #[must_use]
    pub fn generate(random: &mut Random) -> Self {
        let mut bytes = Zeroizing::new([0_u8; GROUPS * GROUP_LETTERS]);
        random.fill_bytes(&mut bytes[..]);
        let mut text = Zeroizing::new(String::with_capacity(GROUPS * (GROUP_LETTERS + 1)));
        for (at, byte) in bytes.iter().enumerate() {
            if at > 0 && at % GROUP_LETTERS == 0 {
                text.push('-');
            }
            text.push(char::from(ALPHABET[usize::from(byte & 31)]));
        }
        Self(text)
    }

    /// Its text, to print once when it was made here.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// Its bytes, as OPAQUE takes them.
    pub(crate) fn bytes(&self) -> &[u8] {
        self.0.as_bytes()
    }
}

impl std::fmt::Debug for Password {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Password([redacted])")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_rules_hold_at_the_edge() {
        assert!(matches!(
            Password::new("short".into()),
            Err(LoginError::TooShort)
        ));
        assert!(matches!(
            Password::new("x".repeat(1025)),
            Err(LoginError::TooLong)
        ));
        assert!(matches!(
            Password::new("eight ch\n".into()),
            Err(LoginError::Control)
        ));
        assert_eq!(
            Password::new("pässwörd mit ümlauts".into())
                .unwrap()
                .bytes(),
            "pässwörd mit ümlauts".as_bytes()
        );
    }

    #[test]
    fn a_made_password_is_four_groups_of_five_and_never_printed_by_debug() {
        let made = Password::generate(&mut Random::from_seed([9; 32]));
        let groups: Vec<&str> = made.as_str().split('-').collect();
        assert_eq!(groups.len(), 4);
        assert!(groups.iter().all(
            |group| group.len() == 5 && group.bytes().all(|letter| ALPHABET.contains(&letter))
        ));
        assert_eq!(format!("{made:?}"), "Password([redacted])");
        assert!(Password::new(made.as_str().to_owned()).is_ok());
    }
}
