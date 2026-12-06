//! The daemon's side of one login, as typestate (P3, api-typestate): OPAQUE's three messages,
//! KE1 from the client, KE2 from the daemon, KE3 from the client. [`PasswordFile::answer`] takes
//! KE1 and gives an [`Answered`] holding KE2 to send; only [`Answered::finish`] with KE3 gives a
//! [`LoggedIn`], and only that keys a channel. Each step consumes the one before, so a login
//! cannot be finished twice or keyed without its last message. Every failure is [`Refused`].

use localixd_e2e::{FrameChannel, FrameOptions};
use opaque_ke::{CredentialFinalization, CredentialRequest, ServerLogin, ServerLoginParameters};
use zeroize::Zeroizing;

use crate::channel::{Side, channel};
use crate::error::Refused;
use crate::file::PasswordFile;
use crate::random::Random;
use crate::suite::{CREDENTIAL, Suite};

impl PasswordFile {
    /// Answers a client's first message (KE1): a login that waits for its last.
    ///
    /// # Errors
    /// [`Refused`] when KE1 does not parse as a message of this suite.
    pub fn answer(&self, first: &[u8], random: &mut Random) -> Result<Answered, Refused> {
        let request = CredentialRequest::<Suite>::deserialize(first).map_err(|_bad| Refused)?;
        let started = ServerLogin::start(
            random,
            &self.setup,
            Some(self.record.clone()),
            request,
            CREDENTIAL,
            ServerLoginParameters::default(),
        )
        .map_err(|_bad| Refused)?;
        Ok(Answered {
            state: started.state,
            first: first.to_vec(),
            reply: started.message.serialize().to_vec(),
        })
    }
}

/// A login whose first message was answered: KE2 to send, KE3 awaited.
pub struct Answered {
    state: ServerLogin<Suite>,
    first: Vec<u8>,
    reply: Vec<u8>,
}

impl Answered {
    /// The daemon's message (KE2), to send to the client.
    #[must_use]
    pub fn reply(&self) -> &[u8] {
        &self.reply
    }

    /// Takes the client's last message (KE3): logged in when the client proved it knows the
    /// password and agrees on the transcript.
    ///
    /// # Errors
    /// [`Refused`] for a wrong password, a client that answered another daemon, or a KE3 that
    /// does not parse, alike.
    pub fn finish(self, last: &[u8]) -> Result<LoggedIn, Refused> {
        let finalization =
            CredentialFinalization::<Suite>::deserialize(last).map_err(|_bad| Refused)?;
        let finished = self
            .state
            .finish(finalization, ServerLoginParameters::default())
            .map_err(|_bad| Refused)?;
        Ok(LoggedIn {
            session_key: Zeroizing::new(finished.session_key.to_vec()),
            transcript: [self.first, self.reply, last.to_vec()],
        })
    }
}

impl std::fmt::Debug for Answered {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Answered").finish_non_exhaustive()
    }
}

/// A finished login: OPAQUE's session key and the three messages it was agreed over.
pub struct LoggedIn {
    session_key: Zeroizing<Vec<u8>>,
    transcript: [Vec<u8>; 3],
}

impl LoggedIn {
    /// The daemon's end of the channel this login keys.
    #[must_use]
    pub fn channel(&self, options: FrameOptions) -> FrameChannel {
        let [first, reply, last] = &self.transcript;
        channel(
            &self.session_key,
            [first, reply, last],
            Side::Daemon,
            options,
        )
    }
}

impl std::fmt::Debug for LoggedIn {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("LoggedIn").finish_non_exhaustive()
    }
}
