//! The account's access tokens (docs/SESSION.md, "The relay's token"): held in memory per session
//! and audience, asked by a refresh only when a request needs one and the one held ends within its
//! margin. One refresh runs at a time for a session: the store's lease holds the refresh token
//! for the exchange, the rotated token is written before the lease goes, and a request that waited
//! finds the fresh token held. `invalid_grant` ends the session; no answer leaves it as it was.

use crate::ports::Lease;
use crate::service::SessionService;
use crate::upstream::TokenFailure;
use session_domain::{Seconds, SessionId, Timestamp};
use std::sync::PoisonError;

/// Whose audience an access token is for.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Audience {
    /// The issuer's own (UserInfo).
    Issuer,
    /// The relay.
    Relay,
}

/// An access token held, with its end.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Held {
    pub(crate) token: String,
    pub(crate) exp: Timestamp,
}

impl SessionService {
    /// The token held for `id` and `audience` that lasts more than `margin` from now.
    fn fresh(&self, id: &SessionId, audience: Audience, margin: Seconds) -> Option<Held> {
        let now = self.now();
        let held = self.held.lock().unwrap_or_else(PoisonError::into_inner);
        held.get(&(id.clone(), audience))
            .filter(|h| now.until(h.exp) > margin)
            .cloned()
    }

    /// Holds `token` for `id` and `audience` until `exp`.
    pub(crate) fn hold(&self, id: &SessionId, audience: Audience, token: String, exp: Timestamp) {
        let mut held = self.held.lock().unwrap_or_else(PoisonError::into_inner);
        held.insert((id.clone(), audience), Held { token, exp });
    }

    /// A token for `audience` of the session `id` lasting more than `margin`: the one held, or
    /// a refresh's, one refresh at a time.
    ///
    /// # Errors
    /// `Gone` when the session is gone or the issuer refused it (it is forgotten then),
    /// `Unavailable` when the store or the issuer did not answer.
    pub(crate) async fn token(
        &self,
        id: &SessionId,
        audience: Audience,
        margin: Seconds,
    ) -> Result<Held, TokenFailure> {
        if let Some(held) = self.fresh(id, audience, margin) {
            return Ok(held);
        }
        let lease = self.ports.store.lease(id).await;
        let lease = lease.map_err(|_down| TokenFailure::Unavailable)?;
        let lease = lease.ok_or(TokenFailure::Gone)?;
        // A request that waited for the lease finds what the one before it refreshed.
        if let Some(held) = self.fresh(id, audience, margin) {
            let _released = lease.release().await;
            return Ok(held);
        }
        self.refreshed(id, audience, lease).await
    }

    /// The refresh, under `lease`: the rotated token stored before the lease goes.
    async fn refreshed(
        &self,
        id: &SessionId,
        audience: Audience,
        lease: Box<dyn Lease>,
    ) -> Result<Held, TokenFailure> {
        let Some(refresh) = self.ports.sealer.open(id, lease.sealed()) else {
            let _released = lease.release().await;
            let _forgotten = self.forget(id).await;
            return Err(TokenFailure::Gone);
        };
        let resource = match audience {
            Audience::Issuer => None,
            Audience::Relay => Some(self.settings.relay.as_str()),
        };
        let answer = self.ports.issuer.refresh(&refresh, resource).await;
        let tokens = match answer {
            Ok(tokens) => tokens,
            Err(failure) => {
                let _released = lease.release().await;
                if failure == TokenFailure::Gone {
                    self.forget(id)
                        .await
                        .map_err(|_down| TokenFailure::Unavailable)?;
                }
                return Err(failure);
            }
        };
        let next = tokens.refresh.as_deref().unwrap_or(&refresh);
        let sealed = self.ports.sealer.seal(id, next);
        let committed = lease.commit(sealed).await;
        committed.map_err(|_down| TokenFailure::Unavailable)?;
        let exp = self.exp_of(tokens.exp, tokens.expires_in);
        self.hold(id, audience, tokens.access.clone(), exp);
        Ok(Held {
            token: tokens.access,
            exp,
        })
    }

    /// An access token's end: its `exp`, else `expires_in` from now.
    pub(crate) fn exp_of(&self, exp: Option<u64>, expires_in: u64) -> Timestamp {
        exp.map_or_else(
            || self.now().after(Seconds::new(expires_in)),
            Timestamp::from_secs,
        )
    }
}

#[cfg(test)]
#[path = "tokens_tests.rs"]
mod tests;
