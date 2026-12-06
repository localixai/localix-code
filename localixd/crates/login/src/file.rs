//! The password file: what the daemon keeps of its password. Made by running both halves of
//! OPAQUE's registration here, the client's with the password and the server's without it, and
//! keeping only the server's: its setup (the OPRF seed and the daemon's long-term ristretto255 key
//! pair) and the registration record (the client's public key, a masking key and the sealed
//! envelope). Nothing in it is equal to the password or opens without it: an offline guess at a
//! stolen file costs one argon2id stretch per guess, and the file opens no login by itself.
//!
//! On disk it is `MAGIC || u16be(len) || setup || u16be(len) || record`; the version is in the
//! magic, and a change to the suite (`suite.rs`) is a new one.

use opaque_ke::{
    ClientRegistration, ClientRegistrationFinishParameters, ServerRegistration, ServerSetup,
};
use zeroize::Zeroizing;

use crate::error::LoginError;
use crate::password::Password;
use crate::random::Random;
use crate::suite::{CREDENTIAL, Suite};

/// The first bytes of a password file of this version.
const MAGIC: &[u8; 12] = b"localixd-pw1";

/// What the daemon keeps of its password.
pub struct PasswordFile {
    pub(crate) setup: ServerSetup<Suite>,
    pub(crate) record: ServerRegistration<Suite>,
}

impl PasswordFile {
    /// The file for `password`, under a server setup made now: a new file is a new daemon key, so
    /// a client that pinned the old one sees a different server.
    ///
    /// # Errors
    /// [`LoginError::Register`] when OPAQUE refuses a step, which it does only for a stretch that
    /// failed (argon2id out of memory).
    pub fn create(password: &Password, random: &mut Random) -> Result<Self, LoginError> {
        let setup = ServerSetup::<Suite>::new(random);
        let client = ClientRegistration::<Suite>::start(random, password.bytes())
            .map_err(LoginError::Register)?;
        let server = ServerRegistration::<Suite>::start(&setup, client.message, CREDENTIAL)
            .map_err(LoginError::Register)?;
        // No identifiers (each side is named by its public key, as a browser's client does) and
        // the suite's own stretch.
        let finished = client
            .state
            .finish(
                random,
                password.bytes(),
                server.message,
                ClientRegistrationFinishParameters::default(),
            )
            .map_err(LoginError::Register)?;
        Ok(Self {
            setup,
            record: ServerRegistration::finish(finished.message),
        })
    }

    /// The daemon's long-term public key, 32 bytes: what a client that logged in once may pin.
    #[must_use]
    pub fn server_key(&self) -> Vec<u8> {
        self.setup.keypair().public().serialize().to_vec()
    }

    /// The file's bytes. They hold the daemon's private key: written 0600 and wiped from memory.
    #[must_use]
    pub fn to_bytes(&self) -> Zeroizing<Vec<u8>> {
        let setup = Zeroizing::new(self.setup.serialize());
        let record = self.record.serialize();
        let mut out = Zeroizing::new(Vec::with_capacity(
            MAGIC.len() + 4 + setup.len() + record.len(),
        ));
        out.extend_from_slice(MAGIC);
        for part in [&setup[..], &record[..]] {
            // Both are under 300 bytes for this suite; `u16` holds them with room.
            out.extend_from_slice(&u16::try_from(part.len()).unwrap_or(u16::MAX).to_be_bytes());
            out.extend_from_slice(part);
        }
        out
    }

    /// A file read back.
    ///
    /// # Errors
    /// [`LoginError::NotAFile`] for bytes that are not a whole file of this version.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, LoginError> {
        let rest = bytes.strip_prefix(MAGIC).ok_or(LoginError::NotAFile)?;
        let (setup, rest) = part(rest)?;
        let (record, rest) = part(rest)?;
        if !rest.is_empty() {
            return Err(LoginError::NotAFile);
        }
        Ok(Self {
            setup: ServerSetup::deserialize(setup).map_err(|_bad| LoginError::NotAFile)?,
            record: ServerRegistration::deserialize(record).map_err(|_bad| LoginError::NotAFile)?,
        })
    }
}

/// One length-prefixed part, and what follows it.
fn part(bytes: &[u8]) -> Result<(&[u8], &[u8]), LoginError> {
    let (length, rest) = bytes.split_first_chunk::<2>().ok_or(LoginError::NotAFile)?;
    let length = usize::from(u16::from_be_bytes(*length));
    if rest.len() < length {
        return Err(LoginError::NotAFile);
    }
    Ok(rest.split_at(length))
}

impl std::fmt::Debug for PasswordFile {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PasswordFile").finish_non_exhaustive()
    }
}
