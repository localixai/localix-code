//! What the page asks (docs/SESSION.md, "What the page asks"): who is signed in (the profile asked
//! of UserInfo again when older than a day), the account's machines and trust log as the relay
//! gives them, the account's computers read and one taken off, a ticket for one socket with the
//! digest its proof signs, and a later deadline for the page's sockets. Each takes the live session and the token it needs.

use crate::service::{Refusal, SessionService};
use crate::tokens::{Audience, Held};
use crate::upstream::{Listed, Relayed, TokenFailure};
use session_domain::{Account, DeviceId, Profile, Purpose, Seconds, Session};

/// How long before its end a held relay token is replaced for a request.
const MARGIN: Seconds = Seconds::new(60);
/// How long before its end a held relay token is replaced for a deadline's move.
const KEEP_MARGIN: Seconds = Seconds::new(300);

/// Who is signed in.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SessionView {
    /// The account.
    pub account: Account,
    /// The profile kept.
    pub profile: Profile,
    /// The seconds the session's cookie has left.
    pub left: Seconds,
}

/// A ticket for one socket at the relay.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TicketAnswer {
    /// The ticket.
    pub ticket: String,
    /// The base64url SHA-256 of the token the ticket was issued for: what the proof signs.
    pub token_digest: String,
    /// The ticket's life, as the relay said it.
    pub expires_in: u64,
    /// The token's `exp`: when a socket opened by the ticket ends unless moved.
    pub deadline: u64,
}

impl From<TokenFailure> for Refusal {
    fn from(failure: TokenFailure) -> Self {
        match failure {
            TokenFailure::Gone => Self::SignedOut,
            TokenFailure::Unavailable => Self::Unavailable,
        }
    }
}

fn relayed<T>(answer: Relayed<T>) -> Result<T, Refusal> {
    match answer {
        Relayed::Answer(value) => Ok(value),
        Relayed::Refused(_) => Err(Refusal::Relay),
        Relayed::Unreachable => Err(Refusal::Unavailable),
    }
}

impl SessionService {
    /// Who the session of the cookie `secret` is for; none when there is none (or it just ended).
    ///
    /// # Errors
    /// `StoreDown` when the store could not answer.
    pub async fn view(
        &self,
        secret: Option<&str>,
    ) -> Result<Option<SessionView>, crate::StoreDown> {
        let Some(session) = self.current(secret).await? else {
            return Ok(None);
        };
        let left = self.left(&session);
        let mut profile = session.profile.clone();
        if session.profile_is_stale(self.now(), self.settings.profile) {
            match self.token(&session.id, Audience::Issuer, MARGIN).await {
                Ok(held) => profile = self.reprofiled(&session, &held).await.unwrap_or(profile),
                Err(TokenFailure::Gone) => return Ok(None),
                Err(TokenFailure::Unavailable) => {}
            }
        }
        Ok(Some(SessionView {
            account: session.account,
            profile,
            left,
        }))
    }

    /// The profile UserInfo gives now for `session`, kept; none when it does not answer.
    async fn reprofiled(&self, session: &Session, held: &Held) -> Option<Profile> {
        let info = self.ports.issuer.userinfo(&held.token).await?;
        if info.sub != session.account.sub.as_str() {
            return None;
        }
        let kept = self
            .ports
            .store
            .profiled(&session.id, info.profile.clone(), self.now())
            .await;
        kept.ok().map(|()| info.profile)
    }

    /// The live session of `secret` and its token for the relay.
    async fn relay_token(&self, secret: Option<&str>, margin: Seconds) -> Result<Held, Refusal> {
        let session = self.current(secret).await?.ok_or(Refusal::SignedOut)?;
        Ok(self.token(&session.id, Audience::Relay, margin).await?)
    }

    /// Makes sure a token for the relay is held for the session of `secret`, a refresh's when
    /// none is: the step of a long-held request that must not be cancelled.
    ///
    /// # Errors
    /// `SignedOut` or `Unavailable`.
    pub async fn relay_ready(&self, secret: Option<&str>) -> Result<(), Refusal> {
        self.relay_token(secret, MARGIN).await.map(drop)
    }

    /// The account's machines, the relay's body as it came.
    ///
    /// # Errors
    /// `SignedOut`, `Unavailable`, or `Relay` when the relay refused.
    pub async fn machines(&self, secret: Option<&str>) -> Result<Vec<u8>, Refusal> {
        let held = self.relay_token(secret, MARGIN).await?;
        relayed(self.ports.relay.machines(&held.token).await)
    }

    /// A page of the account's trust log after `after`, the relay's body as it came.
    ///
    /// # Errors
    /// `SignedOut`, `Unavailable`, or `Relay` when the relay refused.
    pub async fn log(&self, secret: Option<&str>, after: &str) -> Result<Vec<u8>, Refusal> {
        let held = self.relay_token(secret, MARGIN).await?;
        relayed(self.ports.relay.log(&held.token, after).await)
    }

    /// The account's computers, the relay's answer as it came; with `wait`, held as long as the
    /// relay holds it, until the list's revision is another.
    ///
    /// # Errors
    /// `SignedOut`, `Unavailable`, or `Relay` when the relay refused.
    pub async fn computers(
        &self,
        secret: Option<&str>,
        wait: Option<&str>,
    ) -> Result<Listed, Refusal> {
        let held = self.relay_token(secret, MARGIN).await?;
        relayed(self.ports.relay.computers(&held.token, wait).await)
    }

    /// Takes `device` off the account's computers.
    ///
    /// # Errors
    /// `SignedOut`, `Unavailable`, `Linked` (its link is held) or `Relay`.
    pub async fn forget_computer(
        &self,
        secret: Option<&str>,
        device: &DeviceId,
    ) -> Result<(), Refusal> {
        let held = self.relay_token(secret, MARGIN).await?;
        let answer = self.ports.relay.forget(&held.token, device).await;
        if answer == Relayed::Refused(409) {
            return Err(Refusal::Linked);
        }
        relayed(answer)
    }

    /// A ticket for one socket for `purpose`.
    ///
    /// # Errors
    /// `SignedOut`, `Unavailable`, `Untrusted` (a machine the log does not hold) or `Relay`.
    pub async fn ticket(
        &self,
        secret: Option<&str>,
        purpose: &Purpose,
    ) -> Result<TicketAnswer, Refusal> {
        let held = self.relay_token(secret, MARGIN).await?;
        let answer = self.ports.relay.ticket(&held.token, purpose).await;
        if answer == Relayed::Refused(403) {
            return Err(Refusal::Untrusted);
        }
        let (ticket, expires_in) = relayed(answer)?;
        let token_digest = self.ports.digests.s256(&held.token);
        Ok(TicketAnswer {
            ticket,
            token_digest,
            expires_in,
            deadline: held.exp.secs(),
        })
    }

    /// Moves the deadline of `device`'s sockets at the relay, a fresh token asked first when the
    /// one held ends within five minutes; the new deadline.
    ///
    /// # Errors
    /// `SignedOut`, `Unavailable`, or `Relay` when the relay refused.
    pub async fn keep(&self, secret: Option<&str>, device: &DeviceId) -> Result<u64, Refusal> {
        let held = self.relay_token(secret, KEEP_MARGIN).await?;
        relayed(self.ports.relay.renew(&held.token, device).await)
    }
}

#[cfg(test)]
#[path = "page_tests.rs"]
mod tests;
